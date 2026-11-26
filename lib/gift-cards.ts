import { randomInt } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe, getStudioStripeAccount, getOrCreateStripeCustomer } from "@/lib/stripe";
import { ukDateStr } from "@/lib/date-utils";

/**
 * Gift cards on the public site: what's for sale, starting a purchase, and
 * claiming one. Payment confirmation and the emails live in forma-admin
 * (lib/gift-cards), which the Stripe webhook calls.
 */

export interface GiftCardTier {
  id: string;
  name: string;
  credits: number;
  /** null for a card priced by the class picked (see priced_by_class). */
  price_pence: number | null;
  /** The one-class card: the buyer picks a class and pays its drop-in price. */
  priced_by_class: boolean;
  pack_validity_days: number;
  claim_months: number;
}

/** A class a single-class gift card can be bought for. */
export interface GiftableClass {
  id: string;
  name: string;
  price_pence: number;
}

export const GIFT_NAME_MAX = 30;

/**
 * Tiers on sale: active, and either priced or priced by the class picked.
 * A tier with neither stays hidden.
 */
export async function getGiftCardTiers(studioId: string): Promise<GiftCardTier[]> {
  const { data, error } = await createAdminClient()
    .from("gift_card_tiers")
    .select("id, name, credits, price_pence, priced_by_class, pack_validity_days, claim_months")
    .eq("studio_id", studioId)
    .eq("is_active", true)
    .or("price_pence.not.is.null,priced_by_class.eq.true")
    .order("sort_order");
  // Before the migration runs the table doesn't exist: show no gift cards.
  if (error) return [];
  return (data ?? []) as GiftCardTier[];
}

/** Every class, with its drop-in price, for the single-class card's dropdown. */
export async function getGiftableClasses(studioId: string): Promise<GiftableClass[]> {
  const { data } = await createAdminClient()
    .from("classes")
    .select("id, name, price_pence")
    .eq("studio_id", studioId)
    .order("name");
  return ((data ?? []) as GiftableClass[]).map((c) => ({ ...c, name: c.name.replace(/\s+/g, " ").trim() }));
}

/** "5 classes", or "1 Barre class" for a single-class card. */
export function giftValue(credits: number, className?: string | null): string {
  if (className) return credits === 1 ? `1 ${className} class` : `${credits} ${className} classes`;
  return credits === 1 ? "1 class" : `${credits} classes`;
}

// No 0/O, 1/I/L: the code gets read off paper and typed in.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newCode(): string {
  const pick = () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  const block = () => Array.from({ length: 4 }, pick).join("");
  return `BURN-${block()}-${block()}`;
}

export interface GiftPurchaseInput {
  tierId: string;
  /** Required for the single-class card: the class it's for. */
  classId: string | null;
  recipientName: string;
  senderName: string;
  recipientEmail: string | null;
  sendOn: string | null;
}

/**
 * Hold a gift card (status "pending") and create the PaymentIntent that pays
 * for it. The webhook flips it to "paid" and sends the voucher.
 */
/** A buyer without an account: who to send the voucher and receipt to. */
export interface GuestBuyer {
  email: string;
  name: string;
}

/**
 * Hold a gift card and create its payment. Either a signed-in member buys
 * it (userId) or a guest does (guest: email + name); claiming it always needs
 * an account.
 */
export async function createGiftCardPaymentIntent(
  userId: string | null,
  studioId: string,
  input: GiftPurchaseInput,
  guest: GuestBuyer | null = null
) {
  if (!userId && !guest) throw new Error("Add your email so we can send you the voucher.");
  const supabase = createAdminClient();
  const stripe = getStripe();

  const { data: tier } = await supabase
    .from("gift_card_tiers")
    .select("id, name, credits, price_pence, priced_by_class, pack_validity_days, claim_months")
    .eq("id", input.tierId)
    .eq("studio_id", studioId)
    .eq("is_active", true)
    .maybeSingle();
  if (!tier || (!tier.priced_by_class && !tier.price_pence)) throw new Error("That gift card isn't available.");

  // The single-class card costs whatever that class's drop-in costs, and its
  // credit will only book that class. The price is read here, never trusted
  // from the browser.
  let amountPence = tier.price_pence as number;
  let giftClass: { id: string; name: string } | null = null;
  if (tier.priced_by_class) {
    if (!input.classId) throw new Error("Pick which class the gift is for.");
    const { data: cls } = await supabase
      .from("classes")
      .select("id, name, price_pence")
      .eq("id", input.classId)
      .eq("studio_id", studioId)
      .maybeSingle();
    if (!cls || !cls.price_pence) throw new Error("That class isn't available as a gift.");
    amountPence = cls.price_pence;
    giftClass = { id: cls.id, name: String(cls.name).replace(/\s+/g, " ").trim() };
  }

  if (input.recipientEmail && input.sendOn && input.sendOn < ukDateStr()) {
    throw new Error("Pick today or a date in the future to send it.");
  }

  // Insert with a fresh code; on the (very unlikely) collision, try again.
  let card: { id: string; code: string; access_token: string } | null = null;
  for (let attempt = 0; attempt < 5 && !card; attempt++) {
    const { data, error } = await supabase
      .from("gift_cards")
      .insert({
        studio_id: studioId,
        tier_id: tier.id,
        code: newCode(),
        credits: tier.credits,
        amount_pence: amountPence,
        class_id: giftClass?.id ?? null,
        pack_validity_days: tier.pack_validity_days,
        claim_months: tier.claim_months,
        buyer_profile_id: userId,
        buyer_email: userId ? null : guest!.email,
        buyer_name: userId ? null : guest!.name,
        recipient_name: input.recipientName,
        sender_name: input.senderName,
        recipient_email: input.recipientEmail,
        send_on: input.recipientEmail ? input.sendOn : null,
      })
      .select("id, code, access_token")
      .single();
    if (!error) card = data;
    else if (error.code !== "23505") throw new Error(error.message);
  }
  if (!card) throw new Error("Couldn't start the gift card. Please try again.");

  const stripeAccountId = await getStudioStripeAccount(studioId);
  // Members pay as their Stripe customer; guests pay without one, and get
  // Stripe's receipt at the email they gave.
  let customerId: string | undefined;
  let receiptEmail: string | undefined = guest?.email;
  if (userId) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", userId)
      .single();
    customerId = await getOrCreateStripeCustomer({
      profileId: userId,
      email: profile?.email || "",
      fullName: profile?.full_name || null,
      stripeAccountId,
    });
    receiptEmail = profile?.email || undefined;
  }

  const paymentIntent = await stripe.paymentIntents.create(
    {
      amount: amountPence,
      currency: "gbp",
      ...(customerId ? { customer: customerId } : {}),
      receipt_email: receiptEmail,
      description: `Gift card: ${giftValue(tier.credits, giftClass?.name)} for ${input.recipientName}`,
      metadata: {
        type: "gift_card",
        gift_card_id: card.id,
        ...(userId ? { profile_id: userId } : { guest: "true" }),
        studio_id: studioId,
      },
      automatic_payment_methods: { enabled: true },
    },
    stripeAccountId ? { stripeAccount: stripeAccountId } : undefined
  );
  if (!paymentIntent.client_secret) throw new Error("Failed to create payment intent");

  // The webhook can still match the payment without this (it goes by the
  // card id in the metadata), but refunds and revenue reports need it.
  const { error: linkError } = await supabase
    .from("gift_cards")
    .update({ stripe_payment_intent_id: paymentIntent.id })
    .eq("id", card.id);
  if (linkError) console.error("[gift-cards] Couldn't save payment intent on", card.id, linkError.message);

  return {
    clientSecret: paymentIntent.client_secret,
    stripeAccountId,
    giftCardId: card.id,
    // Private key to this card: lets a guest check the payment and download
    // the voucher without an account.
    accessToken: card.access_token as string,
    displayData: {
      name: `Gift card for ${input.recipientName}`,
      pricePounds: (amountPence / 100).toFixed(2),
      description: giftClass ? `${giftValue(1, giftClass.name)} · that class only` : `${giftValue(tier.credits)} · any class`,
    },
  };
}

/**
 * Paying for a gift card the studio set up (the "pay" link Lucy emails from
 * the dashboard). The card already exists with its price; this only makes,
 * or reuses, the Stripe payment for it. From there the webhook treats it like
 * any gift card bought on the site.
 *
 * Only a card that was requested by the studio, is still pending, and whose
 * private token matches can be paid this way.
 */
export async function createGiftCardRequestPaymentIntent(studioId: string, giftCardId: string, token: string) {
  const supabase = createAdminClient();
  const stripe = getStripe();

  const { data: card } = await supabase
    .from("gift_cards")
    .select("id, status, credits, amount_pence, recipient_name, buyer_email, requested_at, stripe_payment_intent_id, access_token, classes(name)")
    .eq("id", giftCardId)
    .eq("studio_id", studioId)
    .eq("access_token", token)
    .maybeSingle();
  if (!card || !card.requested_at) throw new Error("We can't find that gift card.");
  if (card.status === "paid" || card.status === "redeemed") throw new Error("This gift card has already been paid for.");
  if (card.status !== "pending") throw new Error("This gift card is no longer available. Get in touch with the studio.");

  const cls = (Array.isArray(card.classes) ? card.classes[0] : card.classes) as { name: string } | null;
  const className = cls?.name ? cls.name.replace(/\s+/g, " ").trim() : null;
  const stripeAccountId = await getStudioStripeAccount(studioId);
  const opts = stripeAccountId ? { stripeAccount: stripeAccountId } : undefined;

  // Opening the link twice shouldn't make two payments: reuse one that's
  // still waiting to be paid.
  let paymentIntent = null as Awaited<ReturnType<typeof stripe.paymentIntents.retrieve>> | null;
  if (card.stripe_payment_intent_id) {
    const existing = await stripe.paymentIntents.retrieve(card.stripe_payment_intent_id, opts);
    if (existing.status === "succeeded" || existing.status === "processing") {
      throw new Error("This gift card has already been paid for.");
    }
    if (existing.status !== "canceled" && existing.amount === card.amount_pence) paymentIntent = existing;
  }
  if (!paymentIntent) {
    paymentIntent = await stripe.paymentIntents.create(
      {
        amount: card.amount_pence,
        currency: "gbp",
        receipt_email: card.buyer_email ?? undefined,
        description: `Gift card: ${giftValue(card.credits, className)} for ${card.recipient_name}`,
        metadata: {
          type: "gift_card",
          gift_card_id: card.id,
          guest: "true",
          requested: "true",
          studio_id: studioId,
        },
        automatic_payment_methods: { enabled: true },
      },
      opts
    );
    const { error } = await supabase
      .from("gift_cards")
      .update({ stripe_payment_intent_id: paymentIntent.id })
      .eq("id", card.id)
      .eq("status", "pending");
    if (error) throw new Error("Couldn't start the payment. Please try again.");
  }
  if (!paymentIntent.client_secret) throw new Error("Failed to create payment intent");

  return {
    clientSecret: paymentIntent.client_secret,
    stripeAccountId,
    giftCardId: card.id,
    accessToken: card.access_token as string,
    displayData: {
      name: `Gift card for ${card.recipient_name}`,
      pricePounds: (card.amount_pence / 100).toFixed(2),
      description: className ? `${giftValue(1, className)} · that class only` : `${giftValue(card.credits)} · any class`,
    },
  };
}

export type RedeemOutcome =
  | "redeemed"
  | "not_found"
  | "not_paid"
  | "already_redeemed"
  | "expired"
  | "refunded";

export async function redeemGiftCard(studioId: string, code: string, profileId: string) {
  const { data, error } = await createAdminClient().rpc("redeem_gift_card", {
    p_studio_id: studioId,
    p_code: code,
    p_profile_id: profileId,
  });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as {
    outcome: RedeemOutcome;
    class_pack_id: string | null;
    credits: number | null;
    pack_expires_at: string | null;
  };
  // A single-class card's pack names its class, for "1 Barre class added".
  let className: string | null = null;
  if (row.outcome === "redeemed" && row.class_pack_id) {
    const { data: pack } = await createAdminClient()
      .from("class_packs")
      .select("only_class:classes!class_packs_only_class_id_fkey(name)")
      .eq("id", row.class_pack_id)
      .maybeSingle();
    const only = (Array.isArray(pack?.only_class) ? pack?.only_class[0] : pack?.only_class) as { name: string } | null | undefined;
    className = only?.name ? only.name.replace(/\s+/g, " ").trim() : null;
  }
  return { ...row, className };
}
