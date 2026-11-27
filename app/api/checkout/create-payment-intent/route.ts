import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { logEvent } from "@/lib/monitor/report-error";
import { createClient } from "@/lib/supabase/server";
import {
  createDropinPaymentIntent,
  createPackPaymentIntent,
  createWaitlistClaimPaymentIntent,
} from "@/lib/checkout";
import { getStudioId } from "@/lib/studio-context";
import { createEventTicketPaymentIntent } from "@/lib/event-tickets";
import { createGiftCardPaymentIntent, createGiftCardRequestPaymentIntent, GIFT_NAME_MAX } from "@/lib/gift-cards";

const dropinSchema = z.object({
  type: z.literal("dropin"),
  schedule_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const packSchema = z.object({
  type: z.literal("pack"),
  tier_id: z.string().uuid(),
});

const waitlistClaimSchema = z.object({
  type: z.literal("waitlist_claim"),
  schedule_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  waitlist_token: z.string(),
});

const eventTicketSchema = z.object({
  type: z.literal("event_ticket"),
  event_id: z.string().uuid(),
  quantity: z.number().int().min(1).max(20),
  // Present when claiming a waitlist offer; the quantity then comes from the offer.
  claim_token: z.string().uuid().optional(),
});

const giftName = z.string().trim().min(1).max(GIFT_NAME_MAX);
const giftCardSchema = z
  .object({
    type: z.literal("gift_card"),
    tier_id: z.string().uuid(),
    // The single-class card: which class it's for (its price comes from the class).
    class_id: z.string().uuid().nullable().optional(),
    recipient_name: giftName,
    sender_name: giftName,
    // Blank means "send it to me only".
    recipient_email: z.string().trim().email().max(254).nullable().optional(),
    // Guests only (no account): where the voucher and receipt go.
    buyer_email: z.string().trim().email().max(254).optional(),
    send_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })
  .refine((v) => !v.recipient_email || !!v.send_on, {
    message: "Pick a date to send it on",
    path: ["send_on"],
  });

// Paying for a gift card the studio set up: identified by its private token.
const giftRequestSchema = z.object({
  type: z.literal("gift_card_request"),
  gift_card_id: z.string().uuid(),
  t: z.string().uuid(),
});

const schema = z.discriminatedUnion("type", [
  giftRequestSchema,
  dropinSchema,
  packSchema,
  waitlistClaimSchema,
  eventTicketSchema,
  giftCardSchema,
]);

/**
 * Every checkout that gets as far as a Stripe payment is logged for the
 * status page's checkout breakdown, keyed by the payment id so the webhook's
 * side of the same payment lines up with it.
 */
export async function POST(request: NextRequest) {
  const started = Date.now();
  const requestId = request.headers.get("x-request-id");
  const response = await startPayment(request);
  if (response.ok) {
    const copy = response.clone();
    after(async () => {
      const body = (await copy.json().catch(() => null)) as {
        clientSecret?: string;
        displayData?: { name?: string; pricePounds?: string; description?: string };
      } | null;
      const paymentId = body?.clientSecret?.split("_secret_")[0];
      if (!paymentId) return;
      await logEvent({
        app: "public",
        category: "checkout",
        event: "started",
        message: [body?.displayData?.name, body?.displayData?.description].filter(Boolean).join(" · "),
        correlation: paymentId,
        requestId,
        path: "/api/checkout/create-payment-intent",
        durationMs: Date.now() - started,
        data: { price: body?.displayData?.pricePounds ?? null },
      });
    });
  }
  return response;
}

async function startPayment(request: NextRequest) {
  const supabase = await createClient();
  const studioId = await getStudioId();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const body = await request.json().catch(() => null);

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.type === "gift_card_request") {
      return NextResponse.json(
        await createGiftCardRequestPaymentIntent(studioId, parsed.data.gift_card_id, parsed.data.t)
      );
    }

    // Gift cards are the one thing a visitor can buy without an account.
    if (parsed.data.type === "gift_card") {
      const g = parsed.data;
      if (!user && !g.buyer_email) {
        return NextResponse.json({ error: "Add your email so we can send you the voucher." }, { status: 400 });
      }
      const result = await createGiftCardPaymentIntent(user?.id ?? null, studioId, {
        tierId: g.tier_id,
        classId: g.class_id ?? null,
        recipientName: g.recipient_name,
        senderName: g.sender_name,
        recipientEmail: g.recipient_email || null,
        sendOn: g.recipient_email ? g.send_on ?? null : null,
      }, user ? null : { email: g.buyer_email!, name: g.sender_name });
      return NextResponse.json(result);
    }

    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    if (parsed.data.type === "dropin") {
      const { schedule_id, date } = parsed.data;

      const result = await createDropinPaymentIntent(
        user.id,
        schedule_id,
        date,
        studioId
      );

      return NextResponse.json(result);
    }

    if (parsed.data.type === "pack") {
      const result = await createPackPaymentIntent(
        user.id,
        parsed.data.tier_id,
        studioId
      );

      return NextResponse.json(result);
    }

    if (parsed.data.type === "waitlist_claim") {
      const { schedule_id, date, waitlist_token } = parsed.data;

      const result = await createWaitlistClaimPaymentIntent(
        user.id,
        schedule_id,
        date,
        studioId,
        waitlist_token
      );

      return NextResponse.json(result);
    }

    if (parsed.data.type === "event_ticket") {
      const result = await createEventTicketPaymentIntent({
        userId: user.id,
        studioId,
        eventId: parsed.data.event_id,
        quantity: parsed.data.quantity,
        claimToken: parsed.data.claim_token,
      });

      return NextResponse.json(result);
    }

    return NextResponse.json(
      { error: "Invalid payment type" },
      { status: 400 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create payment";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
