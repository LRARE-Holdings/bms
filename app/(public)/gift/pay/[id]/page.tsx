import Link from "next/link";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStudioId } from "@/lib/studio-context";
import { giftValue } from "@/lib/gift-cards";
import { GiftPayButton } from "@/components/gift/gift-pay-button";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Pay for your gift card | Burn Mat Studio",
  robots: { index: false },
};

const pounds = (p: number) => `£${(p / 100).toFixed(2)}`;

function ukDate(iso: string) {
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/**
 * The link Lucy emails when she sets up a gift card for someone from the
 * dashboard. Works without an account: the card's private token is in the
 * link. Paying here is the same checkout as the gift section on the homepage.
 */
export default async function GiftPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const [{ id }, { t = "" }] = await Promise.all([params, searchParams]);
  const valid = z.string().uuid().safeParse(id).success && z.string().uuid().safeParse(t).success;
  const studioId = await getStudioId();
  const { data: card } = valid
    ? await createAdminClient()
        .from("gift_cards")
        .select("id, status, credits, amount_pence, recipient_name, sender_name, recipient_email, send_on, requested_at, buyer_name, classes(name)")
        .eq("id", id)
        .eq("studio_id", studioId)
        .eq("access_token", t)
        .maybeSingle()
    : { data: null };

  const cls = card ? ((Array.isArray(card.classes) ? card.classes[0] : card.classes) as { name: string } | null) : null;
  const className = cls?.name ? cls.name.replace(/\s+/g, " ").trim() : null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-4 py-2.5 border-b border-sand/70 last:border-b-0">
      <dt className="text-[0.72rem] font-semibold tracking-[0.12em] uppercase text-warm-grey">{label}</dt>
      <dd className="text-[0.9rem] text-cocoa text-right">{value}</dd>
    </div>
  );

  return (
    <section className="pt-28 pb-20 px-5 md:px-10 max-w-[520px] mx-auto">
      <div className="bg-white border border-sand rounded-2xl p-8">
        <p className="text-[0.66rem] font-semibold tracking-[0.2em] uppercase text-gold mb-2 text-center">Gift card</p>
        {!card || !card.requested_at ? (
          <div className="text-center">
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">We can&apos;t find that gift card</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed">
              Check you opened the whole link from the email, or get in touch and we&apos;ll send it again.
            </p>
          </div>
        ) : card.status === "paid" || card.status === "redeemed" ? (
          <div className="text-center">
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">Already paid</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed mb-6">
              The voucher for {card.recipient_name} is in your email.
            </p>
            <a
              href={`/api/gift/${card.id}/voucher?t=${t}`}
              className="inline-block px-8 py-3 bg-gold text-cocoa rounded-full text-[0.78rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors"
            >
              Download the PDF
            </a>
          </div>
        ) : card.status !== "pending" ? (
          <div className="text-center">
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">This gift card was cancelled</h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed">
              Nothing was charged. Get in touch with the studio if you still want it.
            </p>
          </div>
        ) : (
          <>
            <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2 text-center">
              A gift for {card.recipient_name}
            </h1>
            <p className="text-[0.88rem] text-warm-grey leading-relaxed mb-6 text-center">
              Pay below and we&apos;ll email you the voucher and your receipt.
            </p>
            <dl className="mb-7">
              {row("Gift", className ? `${giftValue(1, className)}, that class only` : `${giftValue(card.credits)}, any class`)}
              {row("To", card.recipient_name)}
              {row("From", card.sender_name)}
              {card.recipient_email && card.send_on
                ? row("We email them", card.send_on <= today ? "As soon as you've paid" : ukDate(card.send_on))
                : null}
              {row("Price", pounds(card.amount_pence))}
            </dl>
            <GiftPayButton id={card.id} token={t} price={pounds(card.amount_pence)} />
            <p className="mt-4 text-[0.74rem] text-warm-grey text-center leading-relaxed">
              {card.recipient_name} gets a year to claim it. Once claimed, it works like any class pack.
            </p>
          </>
        )}
        <p className="mt-6 text-center">
          <Link href="/" className="text-[0.78rem] font-semibold text-gold hover:text-cocoa underline underline-offset-2">
            Back to the studio
          </Link>
        </p>
      </div>
    </section>
  );
}
