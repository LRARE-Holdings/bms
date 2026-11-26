"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export const PROMO_DISMISS_COOKIE = "promo_dismissed";

function remaining(endsAt: number, now: number) {
  let s = Math.max(0, Math.floor((endsAt - now) / 1000));
  const d = Math.floor(s / 86400);
  s %= 86400;
  const h = Math.floor(s / 3600);
  s %= 3600;
  const m = Math.floor(s / 60);
  return d > 0
    ? `${d}d ${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`
    : `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

/**
 * Thin announcement bar shown above the navbar while a pack promotion runs.
 *
 * It sits in the page flow and sticks to the top, and it publishes its height
 * as --promo-bar-h so the fixed navbar can sit underneath it. Closing it sets a
 * cookie for this promotion, so the server leaves it out on the next page.
 */
export default function PromotionBar({
  promotionId,
  label,
  offer,
  endsAt,
}: {
  promotionId: string;
  label: string;
  /** "£10 off" or "20% off" */
  offer: string;
  endsAt: string;
}) {
  const end = new Date(endsAt).getTime();
  const [now, setNow] = useState<number | null>(null);
  const [open, setOpen] = useState(true);
  const pathname = usePathname();
  const onHomepage = pathname === "/";

  // The countdown is client-only (the server's clock would disagree with the
  // visitor's by the time the page arrives), so it starts on mount.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--promo-bar-h", open ? "2.25rem" : "0px");
    return () => {
      root.style.removeProperty("--promo-bar-h");
    };
  }, [open]);

  // Past the end while the page is open: take it down.
  if (!open || (now !== null && now >= end)) return null;

  function dismiss() {
    document.cookie = `${PROMO_DISMISS_COOKIE}=${promotionId}; path=/; max-age=${60 * 60 * 24 * 7}; samesite=lax`;
    setOpen(false);
  }

  return (
    <div
      role="region"
      aria-label={`${label} offer`}
      className="sticky top-0 z-[60] h-9 bg-night text-wheat overflow-hidden"
    >
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />
      <div className="h-full max-w-[1100px] mx-auto px-10 flex items-center justify-center gap-3 md:gap-5 text-[0.72rem] whitespace-nowrap">
        <span className="hidden sm:inline text-[0.58rem] font-bold tracking-[0.24em] uppercase text-night bg-gold px-2 py-[3px] rounded">
          {label}
        </span>
        <span className="font-display italic text-[1rem] text-wheat">
          <b className="not-italic font-semibold text-gold">{offer}</b>
          <span className="hidden sm:inline"> every class pack</span>
          <span className="sm:hidden"> packs</span>
        </span>
        <span className="tabular-nums tracking-[0.04em] text-wheat/60" suppressHydrationWarning>
          <span className="hidden md:inline">Ends in </span>
          <b className="font-semibold text-wheat">{now === null ? "" : remaining(end, now)}</b>
        </span>
        <a
          href={onHomepage ? "#pricing" : "/account/packs"}
          className="hidden sm:inline text-[0.64rem] font-semibold tracking-[0.1em] uppercase text-gold border-b border-gold/50 pb-px hover:text-wheat hover:border-wheat transition-colors"
        >
          Shop packs
        </a>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close offer banner"
        className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center text-wheat/45 hover:text-wheat transition-colors"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="M2 2l8 8M10 2l-8 8" />
        </svg>
      </button>
    </div>
  );
}
