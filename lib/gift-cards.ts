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
  price_pence: number;
  pack_validity_days: number;
  claim_months: number;
}

export const GIFT_NAME_MAX = 30;

/** Tiers on sale: active and priced. A tier with no price yet stays hidden. */
export async function getGiftCardTiers(studioId: string): Promise<GiftCardTier[]> {
  const { data, error } = await createAdminClient()
    .from("gift_card_tiers")
    .select("id, name, credits, price_pence, pack_validity_days, claim_months")
    .eq("studio_id", studioId)
    .eq("is_active", true)
    .not("price_pence", "is", null)
    .order("sort_order");
  // Before the migration runs the table doesn't exist: show no gift cards.
  if (error) return [];
  return (data ?? []) as GiftCardTier[];
}

export function giftValue(credits: number): string {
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
  recipientName: string;
  senderName: string;
  recipientEmail: string | null;
  sendOn: string | null;
}

/**
 * Hold a gift card (status "pending") and create the PaymentIntent that pays
 * for it. The webhook flips it to "paid" and sends the voucher.
 */
export async function createGiftCardPaymentIntent(
  userId: string,
  studioId: string,
  input: GiftPurchaseInput
) {
  const supabase = createAdminClient();
  const stripe = getStripe();

  const { data: tier } = await supabase
    .from("gift_card_tiers")
    .select("id, name, credits, price_pence, pack_validity_days, claim_months")
    .eq("id", input.tierId)
    .eq("studio_id", studioId)
    .eq("is_active", true)
    .not("price_pence", "is", null)
    .maybeSingle();
  if (!tier) throw new Error("That gift card isn't available.");

  if (input.recipientEmail && input.sendOn && input.sendOn < ukDateStr()) {
    throw new Error("Pick today or a date in the future to send it.");
  }

  // Insert with a fresh code; on the (very unlikely) collision, try again.
  let card: { id: string; code: string } | null = null;
  for (let attempt = 0; attempt < 5 && !card; attempt++) {
    const { data, error } = await supabase
      .from("gift_cards")
      .insert({
        studio_id: studioId,
        tier_id: tier.id,
        code: newCode(),
        credits: tier.credits,
        amount_pence: tier.price_pence,
        pack_validity_days: tier.pack_validity_days,
        claim_months: tier.claim_months,
        buyer_profile_id: userId,
        recipient_name: input.recipientName,
        sender_name: input.senderName,
        recipient_email: input.recipientEmail,
        send_on: input.recipientEmail ? input.sendOn : null,
      })
      .select("id, code")
      .single();
    if (!error) card = data;
    else if (error.code !== "23505") throw new Error(error.message);
  }
  if (!card) throw new Error("Couldn't start the gift card. Please try again.");

  const stripeAccountId = await getStudioStripeAccount(studioId);
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .single();
  const customerId = await getOrCreateStripeCustomer({
    profileId: userId,
    email: profile?.email || "",
    fullName: profile?.full_name || null,
    stripeAccountId,
  });

  const paymentIntent = await stripe.paymentIntents.create(
    {
      amount: tier.price_pence,
      currency: "gbp",
      customer: customerId,
      receipt_email: profile?.email || undefined,
      description: `Gift card: ${giftValue(tier.credits)} for ${input.recipientName}`,
      metadata: {
        type: "gift_card",
        gift_card_id: card.id,
        profile_id: userId,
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
    displayData: {
      name: `Gift card for ${input.recipientName}`,
      pricePounds: (tier.price_pence / 100).toFixed(2),
      description: `${giftValue(tier.credits)} · any class`,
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
    credits: number | null;
    pack_expires_at: string | null;
  };
  return row;
}
