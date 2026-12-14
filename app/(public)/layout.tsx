export const dynamic = "force-dynamic";

import { cookies } from "next/headers";
import Navbar from "@/components/layout/navbar";
import Footer from "@/components/layout/footer";
import PromotionBar, { PROMO_DISMISS_COOKIE } from "@/components/promotions/promotion-bar";
import { promotionOffer } from "@/lib/promotions";
import { getActivePromotionForDisplay } from "@/lib/public-data";
import { getStudioId } from "@/lib/studio-context";

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [promotion, cookieStore] = await Promise.all([
    getStudioId().then(getActivePromotionForDisplay),
    cookies(),
  ]);
  const showBar =
    promotion !== null &&
    cookieStore.get(PROMO_DISMISS_COOKIE)?.value !== promotion.id;

  return (
    <>
      {showBar && (
        <>
          {/* Set before hydration so the fixed navbar never covers the bar. */}
          <style>{`:root{--promo-bar-h:2.25rem}`}</style>
          <PromotionBar
            promotionId={promotion.id}
            label={promotion.name}
            offer={promotionOffer(promotion)}
            endsAt={promotion.ends_at}
          />
        </>
      )}
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </>
  );
}
