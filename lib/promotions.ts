import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * A dated discount on class packs (Black Friday and the like), set in the
 * `promotions` table.
 *
 * Everything that shows or charges a pack price reads the promotion through
 * `getActivePromotion`, so the banner, the crossed-out prices and the amount
 * Stripe charges all switch on and off at the same moment. Unlike class
 * discounts (which follow the class date), a pack promotion follows the
 * moment of purchase: you get the price if you buy inside the window.
 */
export interface Promotion {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  pack_discount_percent: number;
}

/** The promotion running right now for this studio, if any. Cached per request. */
export const getActivePromotion = cache(
  async (studioId: string): Promise<Promotion | null> => {
    const now = new Date().toISOString();
    const { data, error } = await createAdminClient()
      .from("promotions")
      .select("id, name, starts_at, ends_at, pack_discount_percent")
      .eq("studio_id", studioId)
      .lte("starts_at", now)
      .gt("ends_at", now)
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // A missing table (before the migration runs) or any read error means
    // "no promotion": the site carries on at full price rather than breaking.
    if (error) return null;
    return (data as Promotion | null) ?? null;
  }
);

/** Pack price after the promotion, rounded to the penny. */
export function promotedPackPence(
  pricePence: number,
  promotion: Promotion | null
): number {
  if (!promotion) return pricePence;
  return Math.round((pricePence * (100 - promotion.pack_discount_percent)) / 100);
}

/** "Mon 30 Nov", in UK time. */
export function formatPromotionEnd(endsAt: string): string {
  // The promotion ends at midnight, so show the day it ends *on*.
  const lastMoment = new Date(new Date(endsAt).getTime() - 1);
  return lastMoment.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });
}
