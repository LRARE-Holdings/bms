import Link from "next/link";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Gift card bought | Burn Mat Studio",
};

/**
 * Where checkout sends a gift card buyer after a bank check (3D Secure) that
 * leaves the page. Works without an account: the card's private access token
 * is in the link, and only the buyer has it.
 */
export default async function GiftThanksPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; t?: string }>;
}) {
  const { id = "", t = "" } = await searchParams;
  const valid = z.string().uuid().safeParse(id).success && z.string().uuid().safeParse(t).success;
  const { data: card } = valid
    ? await createAdminClient()
        .from("gift_cards")
        .select("id, status, recipient_name")
        .eq("id", id)
        .eq("access_token", t)
        .maybeSingle()
    : { data: null };

  const paid = card && (card.status === "paid" || card.status === "redeemed");

  return (
    <section className="pt-28 pb-20 px-5 md:px-10 max-w-[520px] mx-auto text-center">
      <div className="bg-white border border-sand rounded-2xl p-8">
        <p className="text-[0.66rem] font-semibold tracking-[0.2em] uppercase text-gold mb-2">Gift card</p>
        {!card ? (
          <>
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">We can&apos;t find that gift card</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed">
              If you&apos;ve paid, the voucher is on its way to your email.
            </p>
          </>
        ) : paid ? (
          <>
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">Thank you</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed mb-6">
              The voucher for {card.recipient_name} is on its way to your email.
            </p>
            <a
              href={`/api/gift/${card.id}/voucher?t=${t}`}
              className="inline-block px-8 py-3 bg-gold text-cocoa rounded-full text-[0.78rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors"
            >
              Download the PDF
            </a>
          </>
        ) : (
          <>
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">Payment received</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed">
              We&apos;re confirming it now. Refresh this page in a minute to download the voucher, or look out for it
              in your email.
            </p>
          </>
        )}
        <p className="mt-6">
          <Link href="/" className="text-[0.78rem] font-semibold text-gold hover:text-cocoa underline underline-offset-2">
            Back to the studio
          </Link>
        </p>
      </div>
    </section>
  );
}
