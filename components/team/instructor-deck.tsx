"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InstructorProfile } from "@/lib/instructor-profiles";

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

/** Before the first nudge on phones, and between the two nudges. */
const NUDGE_FIRST_MS = 3500;
const NUDGE_AGAIN_MS = 7000;
const NUDGE_LIMIT = 2;
const SWIPE_THRESHOLD = 70;

type Tab = "about" | "teaches" | "next";

function listDays(days: number[]): string {
  const names = days.map((d) => DAY_NAMES[d]);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function formatNext(date: string) {
  const d = new Date(date + "T12:00:00Z");
  return {
    weekday: d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
    day: d.getUTCDate(),
    month: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }),
  };
}

/** Where a card sits relative to the one on top. */
function placement(rel: number, n: number, lastDir: number): string {
  if (rel <= 2) return String(rel);
  return lastDir > 0 && rel === n - 1 ? "gone" : "back";
}

function InstructorCard({
  p,
  rel,
  index,
  total,
  onInteract,
}: {
  p: InstructorProfile;
  rel: string;
  index: number;
  total: number;
  onInteract: () => void;
}) {
  const about = p.bio || (p.isFounder ? `${p.firstName} founded the studio.` : "");
  const tabs: [Tab, string][] = [
    ...(about ? ([["about", "About"]] as [Tab, string][]) : []),
    ["teaches", "Teaches"],
    ["next", "Next class"],
  ];
  const [tab, setTab] = useState<Tab>(p.bio ? "about" : "teaches");
  const isTop = rel === "0";
  const next = p.next ? formatNext(p.next.date) : null;

  return (
    <article
      data-rel={rel}
      aria-roledescription="slide"
      aria-label={`${index + 1} of ${total}: ${p.name}`}
      aria-hidden={!isTop}
      inert={!isTop}
      className="deck-card col-start-1 row-start-1 bg-white border border-sand rounded-2xl overflow-hidden grid grid-rows-[auto_1fr] md:grid-rows-1 md:grid-cols-[1fr_42%] md:min-h-[440px] shadow-[0_1px_2px_rgba(71,55,40,0.05),0_14px_36px_rgba(71,55,40,0.07)]"
    >
      <div className="relative bg-sand aspect-[5/4] md:aspect-auto md:order-2 md:min-h-full">
        {p.photoUrl ? (
          <Image
            src={p.photoUrl}
            alt={p.name}
            fill
            draggable={false}
            className="object-cover object-[50%_22%] pointer-events-none"
            sizes="(max-width: 860px) 90vw, 440px"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <Image src="/Burn_Brown.svg" alt="" width={160} height={40} className="w-[46%] h-auto opacity-20" draggable={false} />
          </div>
        )}
      </div>

      <div className="deck-body px-[22px] pt-[22px] pb-6 md:px-10 md:pt-9 md:pb-8 flex flex-col">
        <p className="text-[0.62rem] font-semibold tracking-[0.2em] uppercase text-gold mb-2">{p.role}</p>
        <h3 className="font-display font-medium text-cocoa text-[2.1rem] md:text-[2.6rem] leading-[1.02] mb-4 md:mb-[22px]">
          {p.name}
        </h3>

        <div role="tablist" aria-label={`About ${p.firstName}`} className="flex gap-[18px] md:gap-[22px] border-b border-sand mb-4 md:mb-5">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                onInteract();
              }}
              className={`relative pb-2.5 text-[0.82rem] font-medium transition-colors ${
                tab === key
                  ? "text-cocoa after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-gold"
                  : "text-warm-grey hover:text-cocoa"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-[200px] md:min-h-[190px] text-[0.86rem] md:text-[0.9rem] leading-[1.72] text-slate" role="tabpanel">
          {tab === "about" && (
            <div className="space-y-3">
              {about.split(/\n\s*\n/).map((para, i) => (
                <p key={i}>{para.trim()}</p>
              ))}
            </div>
          )}

          {tab === "teaches" &&
            (p.classes.length > 0 ? (
              <>
                <ul className="flex flex-wrap gap-1.5 mb-[22px]">
                  {p.classes.map((c) => (
                    <li key={c} className="text-[0.62rem] font-semibold tracking-[0.05em] uppercase px-[11px] py-[5px] rounded-full bg-cream text-warm-grey">
                      {c}
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-7 gap-1.5 max-w-[300px]" aria-hidden>
                  {DAY_LETTERS.map((d, i) => (
                    <span
                      key={i}
                      className={`text-center text-[0.7rem] font-semibold rounded-lg border pt-2 pb-1.5 ${
                        p.days.includes(i) ? "bg-cocoa border-cocoa text-wheat" : "border-sand text-[#c9bfae]"
                      }`}
                    >
                      {d}
                    </span>
                  ))}
                </div>
                <p className="text-[0.74rem] text-warm-grey mt-2.5">On the timetable {listDays(p.days)}</p>
              </>
            ) : (
              <p className="text-warm-grey">No classes on the timetable in the next four weeks.</p>
            ))}

          {tab === "next" &&
            (p.next && next ? (
              <>
                <div className="border border-sand rounded-xl px-[18px] py-4 flex items-center gap-4">
                  <div className="font-display text-center min-w-[52px] leading-none">
                    <small className="block font-body text-[0.6rem] font-semibold tracking-[0.14em] uppercase text-warm-grey">
                      {next.weekday}
                    </small>
                    <b className="block text-[2rem] font-medium text-cocoa">{next.day}</b>
                    <small className="block font-body text-[0.6rem] font-semibold tracking-[0.14em] uppercase text-warm-grey">
                      {next.month}
                    </small>
                  </div>
                  <div className="flex-1 text-[0.84rem] text-warm-grey">
                    <strong className="block text-cocoa text-[0.95rem] font-semibold">{p.next.className}</strong>
                    {p.next.time} with {p.firstName}
                  </div>
                </div>
                <a
                  href="#timetable"
                  className="inline-flex items-center gap-2 mt-4 px-[22px] py-[11px] rounded-full bg-cocoa text-wheat text-[0.7rem] font-semibold tracking-[0.08em] uppercase hover:bg-gold hover:text-cocoa transition-colors"
                >
                  Book this class
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <path d="M3 8h10M9 4l4 4-4 4" />
                  </svg>
                </a>
              </>
            ) : (
              <p className="text-warm-grey">No classes on the timetable in the next four weeks.</p>
            ))}
        </div>
      </div>
    </article>
  );
}

/**
 * The team as a stack of cards. Desktop: drag the top card away, use the
 * arrows (or keyboard), or pick a name. Phones: one card at a time, swiped;
 * if nobody touches it, the card nudges sideways twice and then leaves people
 * alone.
 */
export default function InstructorDeck({ profiles }: { profiles: InstructorProfile[] }) {
  const n = profiles.length;
  const [cur, setCur] = useState(0);
  const [lastDir, setLastDir] = useState(1);
  const [hint, setHint] = useState(false);
  const deckRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ el: HTMLElement; x: number; dx: number } | null>(null);
  const touched = useRef(false);
  const nudges = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = useCallback(
    (i: number) => {
      const target = (i + n) % n;
      setLastDir((target - cur + n) % n <= n / 2 ? 1 : -1);
      setCur(target);
    },
    [n, cur]
  );

  const interacted = useCallback(() => {
    touched.current = true;
    if (timer.current) clearTimeout(timer.current);
    setTimeout(() => setHint(false), 600);
  }, []);

  // Phones only: nudge the top card if nobody has touched the deck.
  useEffect(() => {
    const deck = deckRef.current;
    if (!deck || n < 2) return;
    const phone = window.matchMedia("(max-width: 859px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    const schedule = (delay: number) => {
      if (timer.current) clearTimeout(timer.current);
      if (touched.current || !phone.matches || nudges.current >= NUDGE_LIMIT) return;
      timer.current = setTimeout(() => {
        const top = deck.querySelector<HTMLElement>('[data-rel="0"]');
        if (top && !reduced.matches) {
          top.classList.remove("deck-nudge");
          void top.offsetWidth;
          top.classList.add("deck-nudge");
        }
        setHint(true);
        nudges.current++;
        schedule(NUDGE_AGAIN_MS);
      }, delay);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) schedule(NUDGE_FIRST_MS);
        else if (timer.current) clearTimeout(timer.current);
      },
      { threshold: 0.6 }
    );
    io.observe(deck);
    const clear = (e: AnimationEvent) => (e.target as HTMLElement).classList.remove("deck-nudge");
    deck.addEventListener("animationend", clear);
    return () => {
      io.disconnect();
      deck.removeEventListener("animationend", clear);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [n]);

  if (n === 0) return null;

  function onPointerDown(e: React.PointerEvent) {
    const card = (e.target as HTMLElement).closest<HTMLElement>(".deck-card");
    if (!card || card.dataset.rel !== "0" || (e.target as HTMLElement).closest("button,a")) return;
    drag.current = { el: card, x: e.clientX, dx: 0 };
    card.classList.add("deck-dragging");
    card.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    d.dx = e.clientX - d.x;
    d.el.style.transform = `translateX(${d.dx}px) rotate(${d.dx / 24}deg)`;
  }
  function onPointerUp() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.el.classList.remove("deck-dragging");
    d.el.style.transform = "";
    if (d.dx < -SWIPE_THRESHOLD) go(cur + 1);
    else if (d.dx > SWIPE_THRESHOLD) go(cur - 1);
    if (Math.abs(d.dx) > 8) interacted();
  }

  const nextName = profiles[(cur + 1) % n].firstName;

  return (
    <div>
      <div
        ref={deckRef}
        role="region"
        aria-roledescription="carousel"
        aria-label="Instructors"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") { go(cur + 1); interacted(); }
          if (e.key === "ArrowLeft") { go(cur - 1); interacted(); }
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="instructor-deck grid relative select-none touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-gold/50 rounded-2xl"
      >
        {profiles.map((p, i) => (
          <InstructorCard
            key={p.id}
            p={p}
            index={i}
            total={n}
            rel={placement((i - cur + n) % n, n, lastDir)}
            onInteract={interacted}
          />
        ))}
      </div>

      {n > 1 && (
        <>
          {/* Desktop controls */}
          <div className="hidden md:flex items-center justify-between gap-4 mt-7">
            <div className="flex flex-wrap gap-[22px]">
              {profiles.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-current={i === cur}
                  onClick={() => { go(i); interacted(); }}
                  className={`font-display text-[1.15rem] border-b py-0.5 transition-colors ${
                    i === cur ? "text-cocoa border-gold" : "text-warm-grey border-transparent hover:text-cocoa"
                  }`}
                >
                  {p.firstName}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[0.74rem] text-warm-grey tabular-nums mr-2">
                {String(cur + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
              </span>
              {[
                { label: "Previous instructor", step: -1, d: "M13 8H3M7 4L3 8l4 4" },
                { label: "Next instructor", step: 1, d: "M3 8h10M9 4l4 4-4 4" },
              ].map((b) => (
                <button
                  key={b.label}
                  type="button"
                  aria-label={b.label}
                  onClick={() => { go(cur + b.step); interacted(); }}
                  className="w-11 h-11 rounded-full border border-sand bg-white text-cocoa grid place-items-center hover:border-gold hover:bg-cream transition-colors"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                    <path d={b.d} />
                  </svg>
                </button>
              ))}
            </div>
          </div>

          {/* Phone controls */}
          <div className="md:hidden flex justify-center gap-[7px] mt-[18px]" aria-hidden>
            {profiles.map((p, i) => (
              <i key={p.id} className={`h-1.5 rounded-full transition-all duration-300 ${i === cur ? "w-5 bg-gold" : "w-1.5 bg-sand"}`} />
            ))}
          </div>
          <p
            aria-live="polite"
            className={`md:hidden flex justify-center items-center gap-2 mt-3.5 h-[18px] text-[0.76rem] text-warm-grey transition-all duration-400 ${
              hint ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"
            }`}
          >
            {hint && (
              <>
                Swipe for {nextName}
                <svg className="animate-arrow-nudge" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path d="M3 8h10M9 4l4 4-4 4" />
                </svg>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}
