import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getStudioId } from "@/lib/studio-context";
import { redeemGiftCard, giftValue } from "@/lib/gift-cards";

const schema = z.object({ code: z.string().trim().min(6).max(32) });

const MESSAGES: Record<string, string> = {
  not_found: "We can't find that code. Check it against your voucher and try again.",
  not_paid: "That gift card isn't ready yet. Try again in a few minutes.",
  already_redeemed: "That gift card has already been claimed.",
  expired: "That gift card has expired. Get in touch and we'll see what we can do.",
  refunded: "That gift card was refunded, so it can't be claimed.",
};

/** POST /api/gift/redeem — turn a gift card code into a class pack for the signed-in member. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to claim your gift card." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: MESSAGES.not_found }, { status: 400 });

  const studioId = await getStudioId();
  try {
    const result = await redeemGiftCard(studioId, parsed.data.code, user.id);
    if (result.outcome !== "redeemed") {
      return NextResponse.json({ error: MESSAGES[result.outcome] ?? MESSAGES.not_found }, { status: 400 });
    }
    return NextResponse.json({
      credits: result.credits,
      value: giftValue(result.credits ?? 0, result.className),
      classOnly: !!result.className,
      packExpiresAt: result.pack_expires_at,
    });
  } catch (err) {
    console.error("[gift/redeem]", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
