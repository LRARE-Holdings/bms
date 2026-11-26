"use client";

import { useMemo, useState } from "react";
import CheckoutModal from "@/components/checkout/checkout-modal";
import type { GiftCardTier, GiftableClass } from "@/lib/gift-cards";
import { fitVoucherFontSize } from "@/lib/voucher-fit";
import { voucherFont } from "./voucher-font";
import { addMonthsToDate, formatGiftDate } from "@/lib/gift-dates";

const NAME_MAX = 30;

function giftValue(credits: number, className?: string | null) {
  if (className) return credits === 1 ? `1 ${className} class` : `${credits} ${className} classes`;
  return credits === 1 ? "1 class" : `${credits} classes`;
}

const pounds = (p: number) => (p % 100 === 0 ? `£${p / 100}` : `£${(p / 100).toFixed(2)}`);

function weeks(days: number) {
  return days % 7 === 0 ? `${days / 7} weeks` : `${days} days`;
}

/** Bought today (UK), the last day it can be claimed. */
function claimByDate(today: string, months: number) {
  return formatGiftDate(addMonthsToDate(today, months));
}

/** Christmas Day if it's still ahead, otherwise today. */
function defaultSendOn(today: string) {
  const xmas = `${today.slice(0, 4)}-12-25`;
  return today <= xmas ? xmas : today;
}

/**
 * Homepage gift card section. Lucy's voucher fills in as the buyer types, so
 * what they see is what gets printed. Buying needs an account (like every
 * other purchase on the site); signed-out visitors are sent to log in first.
 */
export default function GiftSection({
  tiers,
  classes,
  profileId,
  today,
}: {
  tiers: GiftCardTier[];
  /** For the single-class card's dropdown, with each class's drop-in price. */
  classes: GiftableClass[];
  profileId: string | null;
  /** UK date, YYYY-MM-DD, from the server */
  today: string;
}) {
  const [tierId, setTierId] = useState(tiers[0]?.id ?? "");
  const [classId, setClassId] = useState("");
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [email, setEmail] = useState("");
  // Guests (no account) only: where the voucher and receipt go.
  const [buyerEmail, setBuyerEmail] = useState("");
  const [sendOn, setSendOn] = useState(defaultSendOn(today));
  const [checkout, setCheckout] = useState<null | {
    tierId: string;
    classId: string | null;
    buyerEmail: string | null;
    recipientName: string;
    senderName: string;
    recipientEmail: string | null;
    sendOn: string | null;
  }>(null);
  const [held, setHeld] = useState<{ id: string; token: string } | null>(null);
  const [bought, setBought] = useState<{ id: string; token: string; to: string } | null>(null);
  const [formError, setFormError] = useState("");

  const tier = tiers.find((t) => t.id === tierId) ?? tiers[0];
  const claimBy = useMemo(() => claimByDate(today, tier?.claim_months ?? 12), [today, tier?.claim_months]);

  if (!tier) return null;

  // The single-class card: its price and what it says follow the class picked.
  const pickedClass = tier.priced_by_class ? classes.find((c) => c.id === classId) ?? null : null;
  const pricePence = tier.priced_by_class ? pickedClass?.price_pence ?? null : tier.price_pence;
  const cheapest = classes.length ? Math.min(...classes.map((c) => c.price_pence)) : null;

  function buy() {
    if (tier.priced_by_class && !pickedClass) {
      setFormError("Pick which class the gift is for.");
      return;
    }
    if (!to.trim() || !from.trim()) {
      setFormError("Add who it's to and who it's from.");
      return;
    }
    if (!profileId && !/^\S+@\S+\.\S+$/.test(buyerEmail.trim())) {
      setFormError("Add your email so we can send you the voucher.");
      return;
    }
    if (email.trim() && !sendOn) {
      setFormError("Pick a date to send it on.");
      return;
    }
    setFormError("");
    setCheckout({
      tierId: tier.id,
      classId: pickedClass?.id ?? null,
      buyerEmail: profileId ? null : buyerEmail.trim(),
      recipientName: to.trim(),
      senderName: from.trim(),
      recipientEmail: email.trim() || null,
      sendOn: email.trim() ? sendOn : null,
    });
  }

  const input =
    "w-full bg-white/5 border border-wheat/20 rounded-[10px] px-[13px] py-[11px] text-wheat text-[0.9rem] font-medium outline-none focus:border-gold focus:bg-white/[0.07] placeholder:text-wheat/30 [color-scheme:dark]";
  const label = "block text-[0.6rem] font-semibold tracking-[0.16em] uppercase text-wheat/60 mb-1.5";

  return (
    <section id="gift" className="bg-cocoa py-20 relative overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 50% 50% at 85% 0%, rgba(122,18,18,0.45), transparent 60%), radial-gradient(ellipse 50% 60% at 0% 100%, rgba(196,169,90,0.12), transparent 60%)",
        }}
      />
      <div className="relative px-5 md:px-8 max-w-[1100px] mx-auto">
        <p className="text-[0.66rem] font-semibold tracking-[0.2em] uppercase text-gold mb-2">Gift cards</p>
        <h2 className="font-display text-[clamp(2rem,4vw,3.2rem)] font-normal text-wheat leading-tight mb-3">
          Give someone <em className="text-gold">the burn.</em>
        </h2>
        <p className="text-[0.92rem] text-wheat/65 leading-relaxed max-w-lg">
          Give a single class or a pack of five or ten, and add their name. They get {tier.claim_months === 12 ? "a year" : `${tier.claim_months} months`} to claim it.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-8 mt-10 items-start">
          <div>
            <div role="radiogroup" aria-label="Gift card" className="flex flex-col gap-2.5">
              {tiers.map((t) => {
                const on = t.id === tier.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setTierId(t.id);
                      setFormError("");
                    }}
                    className={`flex items-center gap-4 w-full text-left px-[18px] py-4 rounded-[14px] border transition-colors ${
                      on ? "border-gold bg-gold/10" : "border-wheat/20 bg-white/[0.03] hover:border-gold/50"
                    }`}
                  >
                    <span className={`relative w-4 h-4 rounded-full border-[1.5px] flex-none ${on ? "border-gold" : "border-wheat/40"}`}>
                      {on && <span className="absolute inset-[3px] rounded-full bg-gold" />}
                    </span>
                    <span className="flex-1">
                      <b className="block font-display text-[1.3rem] font-medium text-wheat">{t.name}</b>
                      <small className="text-[0.72rem] text-wheat/55">
                        {t.priced_by_class ? "The class you pick" : "Any class"} · {weeks(t.pack_validity_days)} once claimed
                      </small>
                    </span>
                    <span className="font-display text-[1.5rem] text-gold whitespace-nowrap">
                      {t.priced_by_class ? (
                        on && pickedClass ? (
                          pounds(pickedClass.price_pence)
                        ) : cheapest !== null ? (
                          <>
                            <small className="font-body text-[0.62rem] tracking-[0.08em] uppercase text-wheat/50 mr-1">from</small>
                            {pounds(cheapest)}
                          </>
                        ) : null
                      ) : (
                        pounds(t.price_pence ?? 0)
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3.5 mt-[22px]">
              {tier.priced_by_class && (
                <div className="col-span-2">
                  <label htmlFor="gift-class" className={label}>Which class?</label>
                  <select
                    id="gift-class"
                    value={classId}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setFormError("");
                    }}
                    className={`${input} appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16' fill='none' stroke='%23C4A95A' stroke-width='2'%3E%3Cpath d='M4 6l4 4 4-4'/%3E%3C/svg%3E")] bg-no-repeat bg-[right_14px_center] pr-10`}
                  >
                    <option value="" disabled>
                      Choose a class
                    </option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id} className="text-cocoa">
                        {c.name} · {pounds(c.price_pence)}
                      </option>
                    ))}
                  </select>
                  <p className="text-[0.7rem] text-wheat/45 mt-1.5 leading-relaxed">They can only use it for this class.</p>
                </div>
              )}
              <div>
                <label htmlFor="gift-to" className={label}>To</label>
                <input id="gift-to" value={to} maxLength={NAME_MAX} onChange={(e) => setTo(e.target.value)} placeholder="Their name" className={input} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="gift-from" className={label}>From</label>
                <input id="gift-from" value={from} maxLength={NAME_MAX} onChange={(e) => setFrom(e.target.value)} placeholder="Your name" className={input} autoComplete="off" />
              </div>
              <div className="col-span-2">
                <label htmlFor="gift-email" className={label}>Their email (optional)</label>
                <input id="gift-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={input} />
                <p className="text-[0.7rem] text-wheat/45 mt-1.5 leading-relaxed">Leave this blank and the voucher comes to you only.</p>
              </div>
              {!profileId && (
                <div className="col-span-2">
                  <label htmlFor="gift-buyer-email" className={label}>Your email</label>
                  <input
                    id="gift-buyer-email"
                    type="email"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={input}
                    autoComplete="email"
                  />
                  <p className="text-[0.7rem] text-wheat/45 mt-1.5 leading-relaxed">
                    We send your voucher and receipt here. You don&apos;t need an account to buy one; they&apos;ll need one to claim it.
                  </p>
                </div>
              )}
              {email.trim() && (
                <div className="col-span-2">
                  <label htmlFor="gift-date" className={label}>Send to them on</label>
                  <input id="gift-date" type="date" min={today} value={sendOn} onChange={(e) => setSendOn(e.target.value)} className={input} />
                  <p className="text-[0.7rem] text-wheat/45 mt-1.5 leading-relaxed">We email it that morning. You get your copy as soon as you pay.</p>
                </div>
              )}

              {formError && <p className="col-span-2 text-[0.78rem] text-blush">{formError}</p>}

              {bought ? (
                <div className="col-span-2 rounded-[14px] border border-gold/40 bg-gold/10 px-5 py-4">
                  <p className="text-[0.86rem] text-wheat mb-2">
                    Done. The voucher for {bought.to} is on its way to your inbox.
                  </p>
                  <a href={`/api/gift/${bought.id}/voucher?t=${bought.token}`} className="text-[0.7rem] font-semibold tracking-[0.1em] uppercase text-gold border-b border-gold/50 hover:text-wheat hover:border-wheat transition-colors">
                    Download the PDF
                  </a>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={buy}
                  className="col-span-2 mt-1.5 py-[15px] rounded-full bg-gold text-cocoa text-[0.78rem] font-semibold tracking-[0.08em] uppercase hover:bg-wheat hover:-translate-y-px transition-all duration-300"
                >
                  Buy gift card{pricePence !== null ? ` · ${pounds(pricePence)}` : ""}
                </button>
              )}
            </div>
          </div>

          {/* The voucher as it will print. Field positions match forma-admin's PDF renderer. */}
          <div className="lg:sticky lg:top-24">
            <div
              className="relative w-full aspect-[1748/1240] rounded-[10px] overflow-hidden shadow-[0_30px_80px_rgba(0,0,0,0.45),0_0_0_1px_rgba(223,208,165,0.08)] -rotate-[1.2deg] hover:rotate-0 transition-transform duration-700 [container-type:inline-size]"
              aria-label="Preview of the gift voucher"
              role="img"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/gift/voucher-template.webp" alt="" className="absolute inset-0 w-full h-full" />
              {/* Same boxes as the PDF, in template pixels (1748 wide), shrunk the same way. */}
              {[
                { text: to || "Their name", left: 88, top: 858, w: 395, size: 72, ghost: !to },
                { text: from || "Your name", left: 594, top: 858, w: 470, size: 72, ghost: !from },
                {
                  text: tier.priced_by_class && !pickedClass ? "1 class" : giftValue(tier.credits, pickedClass?.name),
                  left: 88, top: 1066, w: 395, size: 60, ghost: false,
                },
                { text: claimBy, left: 594, top: 1066, w: 470, size: 60, ghost: false },
              ].map((f, i) => {
                const px = fitVoucherFontSize(f.text, f.size, f.w);
                const cq = (n: number) => `${((n / 1748) * 100).toFixed(3)}cqw`;
                return (
                  <div
                    key={i}
                    className={`absolute flex items-end ${voucherFont.className} whitespace-nowrap overflow-hidden text-ellipsis leading-[1.2]`}
                    style={{
                      left: cq(f.left),
                      top: `${((f.top / 1240) * 100).toFixed(2)}%`,
                      width: cq(f.w),
                      height: cq(f.size * 1.2),
                      fontSize: cq(px),
                      color: f.ghost ? "rgba(59,10,10,0.3)" : "#3B0A0A",
                    }}
                  >
                    {f.text}
                  </div>
                );
              })}
              <div className="absolute left-[2.86%] right-[36.38%] top-[97.3%] flex justify-between font-body font-semibold uppercase text-[1.03cqw] tracking-[0.22em] text-[#F8E6AE]">
                <span>Code&nbsp;&nbsp;BURN-····-····</span>
                <span>Claim at burnmatstudio.co.uk/gift</span>
              </div>
            </div>
            <p className="mt-[18px] text-[0.72rem] text-wheat/50 text-center">
              This is the PDF they get. The code arrives once you&apos;ve paid.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-12 pt-8 border-t border-wheat/10">
          {[
            "They open the link in the email or type the code at burnmatstudio.co.uk/gift.",
            "They sign in or create an account. Their pack starts that day.",
            "They book any class with their credits, the same as a normal pack.",
          ].map((t, i) => (
            <div key={i} className="text-[0.82rem] text-wheat/70 leading-relaxed">
              <b className="block font-display text-[2rem] font-light text-gold leading-none mb-1.5">{i + 1}</b>
              {t}
            </div>
          ))}
        </div>
      </div>

      {checkout && (
        <CheckoutModal
          type="gift_card"
          gift={checkout}
          profileId={profileId ?? ""}
          onGiftCardCreated={(id, token) => setHeld({ id, token })}
          onClose={() => setCheckout(null)}
          onSuccess={() => {
            if (held) setBought({ ...held, to: checkout.recipientName });
            setCheckout(null);
          }}
        />
      )}
    </section>
  );
}
