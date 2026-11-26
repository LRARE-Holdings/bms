export const dynamic = "force-dynamic";

import { createClient } from "@/lib/supabase/server";
import { requireAuth, getStudioId } from "@/lib/auth";
import PackStatus from "@/components/account/pack-status";
import AccountHeader from "@/components/account/account-header";
import BuyPackButton from "@/components/checkout/buy-pack-button";
import type { Class, PackTier } from "@/lib/types";
import PriceTag from "@/components/pricing/price-tag";
import { describeUpcomingDiscount } from "@/lib/pricing";
import { getActivePromotion, promotedPackPence, formatPromotionEnd, promotionOffer } from "@/lib/promotions";
import { giftValue } from "@/lib/gift-cards";

export const metadata = {
  title: "Class Packs | Burn Mat Studio",
};

function formatValidity(days: number): string {
  if (days % 7 === 0) {
    const weeks = days / 7;
    return `Use within ${weeks} week${weeks === 1 ? "" : "s"}`;
  }
  return `Use within ${days} day${days === 1 ? "" : "s"}`;
}

export default async function PacksPage() {
  const user = await requireAuth();
  const supabase = await createClient();
  const studioId = await getStudioId();

  const [{ data: packs }, { data: classes }, { data: packTiers }, promotion, { data: giftCards }] =
    await Promise.all([
      supabase
        .from("class_packs")
        .select("*, pack_tiers(name, credits), only_class:classes!class_packs_only_class_id_fkey(name)")
        .eq("profile_id", user.id)
        .eq("studio_id", studioId)
        .gt("credits_remaining", 0)
        .gt("expires_at", new Date().toISOString())
        .order("purchased_at", { ascending: true }),
      supabase
        .from("classes")
        .select("*")
        .eq("studio_id", studioId)
        .order("price_pence", { ascending: false }),
      supabase
        .from("pack_tiers")
        .select("*")
        .eq("studio_id", studioId)
        .eq("is_active", true)
        .order("price_pence", { ascending: false }),
      getActivePromotion(studioId),
      // Gift cards this member bought. Errors (e.g. before the gift card
      // migration) just mean an empty list.
      supabase
        .from("gift_cards")
        .select("id, recipient_name, credits, status, recipient_email, send_on, recipient_emailed_at, created_at, classes(name)")
        .eq("buyer_profile_id", user.id)
        .eq("studio_id", studioId)
        .in("status", ["paid", "redeemed"])
        .order("created_at", { ascending: false }),
    ]);

  const tiers = (packTiers || []) as PackTier[];
  const classNameById = new Map(
    ((classes as Class[]) ?? []).map((c) => [c.id, c.name]),
  );

  const exclusionsByTier: Record<string, string[]> = {};
  if (tiers.length > 0) {
    const { data: exclusions } = await supabase
      .from("pack_tier_excluded_classes")
      .select("pack_tier_id, class_id")
      .in(
        "pack_tier_id",
        tiers.map((t) => t.id),
      );

    for (const row of exclusions ?? []) {
      const tierId = row.pack_tier_id as string;
      const className = classNameById.get(row.class_id as string);
      if (!className) continue;
      if (!exclusionsByTier[tierId]) exclusionsByTier[tierId] = [];
      exclusionsByTier[tierId].push(className);
    }
  }

  return (
    <section className="py-10 px-5 md:px-10 max-w-[1100px]">
      <AccountHeader
        eyebrow="Class packs"
        title="Your packs"
        subtitle="Active packs and credits. Buy a pack to save on every class."
      />

      {/* Active packs */}
      <PackStatus packs={packs || []} />

      {giftCards && giftCards.length > 0 && (
        <div className="mt-10">
          <h2 className="font-display text-[clamp(1.4rem,2.5vw,1.8rem)] font-semibold text-cocoa leading-tight mb-1">
            Gift cards you&apos;ve bought
          </h2>
          <p className="text-[0.84rem] text-warm-grey mb-4">Download a voucher again any time.</p>
          <div className="bg-white border border-sand rounded-2xl overflow-hidden">
            {giftCards.map((g) => {
              const status =
                g.status === "redeemed"
                  ? "Claimed"
                  : g.recipient_email && !g.recipient_emailed_at && g.send_on
                    ? `Emails ${new Date(g.send_on + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`
                    : "Not claimed yet";
              return (
                <div key={g.id} className="flex items-center justify-between gap-4 px-5 py-3 border-b border-sand last:border-b-0">
                  <div>
                    <p className="font-semibold text-[0.86rem] text-cocoa">
                      {giftValue(g.credits, (g.classes as unknown as { name: string } | null)?.name)} for {g.recipient_name}
                    </p>
                    <p className="text-[0.72rem] text-warm-grey">{status}</p>
                  </div>
                  <a
                    href={`/api/gift/${g.id}/voucher`}
                    className="text-[0.7rem] font-semibold tracking-[0.06em] uppercase text-gold hover:text-cocoa whitespace-nowrap"
                  >
                    Download PDF
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Buy a pack — only show if tiers exist */}
      {tiers.length > 0 && (
        <div className="mt-10">
          <h2 className="font-display text-[clamp(1.4rem,2.5vw,1.8rem)] font-semibold text-cocoa leading-tight mb-1">
            Buy a pack
          </h2>
          <p className="text-[0.84rem] text-warm-grey mb-5">
            Save on every class with a multi-class pack.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {tiers.map((tier, index) => {
              const pricePence = promotedPackPence(tier.price_pence, promotion);
              const perClass = (pricePence / tier.credits / 100).toFixed(2);
              const isBestValue = index === 0 && tiers.length > 1;

              return (
                <div
                  key={tier.id}
                  className={`rounded-2xl p-6 text-center flex flex-col justify-center relative ${
                    isBestValue
                      ? "bg-cocoa"
                      : "bg-white border border-sand"
                  }`}
                >
                  {promotion ? (
                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-gold text-night text-[0.58rem] font-bold tracking-[0.2em] uppercase px-3 py-0.5 rounded-full whitespace-nowrap">
                      {promotion.name}
                    </div>
                  ) : (
                    isBestValue && (
                      <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-ember text-white text-[0.6rem] font-semibold tracking-[0.1em] uppercase px-3 py-0.5 rounded-full">
                        Best value
                      </div>
                    )
                  )}
                  <h3
                    className={`font-display text-xl font-semibold mb-0.5 ${
                      isBestValue ? "text-wheat" : "text-cocoa"
                    }`}
                  >
                    {tier.name}
                  </h3>
                  {promotion && (
                    <p
                      className={`text-[0.84rem] line-through decoration-ember mt-1 ${
                        isBestValue ? "text-wheat/60" : "text-warm-grey"
                      }`}
                    >
                      &pound;{(tier.price_pence / 100).toFixed(2)}
                    </p>
                  )}
                  <div
                    className={`font-display text-[2.2rem] font-light my-1 ${
                      isBestValue ? (promotion ? "text-gold" : "text-wheat") : "text-cocoa"
                    }`}
                  >
                    &pound;{(pricePence / 100).toFixed(2)}
                  </div>
                  <p className="text-[0.72rem] text-warm-grey mb-0.5">
                    &pound;{perClass} per class
                  </p>
                  <p className="text-[0.68rem] text-warm-grey">
                    {formatValidity(tier.validity_days)}
                  </p>
                  {promotion && (
                    <p className="text-[0.62rem] tracking-[0.08em] uppercase text-ember mt-2">
                      {promotionOffer(promotion)} until {formatPromotionEnd(promotion.ends_at)}
                    </p>
                  )}
                  {exclusionsByTier[tier.id]?.length > 0 && (
                    <p
                      className={`mt-2 text-[0.65rem] leading-snug ${
                        isBestValue ? "text-wheat/70" : "text-warm-grey"
                      }`}
                    >
                      Excludes: {exclusionsByTier[tier.id].join(", ")}
                    </p>
                  )}
                  <BuyPackButton
                    tierId={tier.id}
                    profileId={user.id}
                    className={`block w-full mt-4 py-2.5 rounded-full text-[0.72rem] font-semibold tracking-[0.06em] uppercase text-center border-[1.5px] transition-colors ${
                      isBestValue
                        ? "border-gold text-gold bg-transparent hover:bg-gold hover:text-cocoa"
                        : "border-cocoa text-cocoa bg-transparent hover:bg-cocoa hover:text-wheat"
                    }`}
                  >
                    Buy pack
                  </BuyPackButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Drop-in pricing table */}
      <div className="mt-8">
        <h2 className="font-display text-[clamp(1.4rem,2.5vw,1.8rem)] font-semibold text-cocoa leading-tight mb-1">
          Drop-in prices
        </h2>
        <p className="text-[0.84rem] text-warm-grey mb-4">
          Pay per class without a pack.
        </p>
        <div className="bg-white border border-sand rounded-2xl overflow-hidden">
          {(classes as Class[])?.map((cls) => (
            <div
              key={cls.id}
              className="flex items-center justify-between px-5 py-2.5 border-b border-sand last:border-b-0"
            >
              <div className="flex items-center gap-3">
                <span className="font-semibold text-[0.84rem] text-cocoa">
                  {cls.name}
                </span>
                <span className="text-[0.72rem] text-warm-grey">
                  {cls.duration_mins} min
                </span>
              </div>
              <span className="font-semibold text-[0.84rem] text-cocoa">
                <PriceTag
                  pricePence={cls.price_pence}
                  effectivePence={cls.price_pence}
                  note={describeUpcomingDiscount(cls)}
                />
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
