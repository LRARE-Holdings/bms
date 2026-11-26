"use client";

import Link from "next/link";
import { useState } from "react";

export default function GiftClaimForm({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claimed, setClaimed] = useState<{ value: string; packExpiresAt: string | null; classOnly: boolean } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/gift/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      setClaimed({ value: data.value, packExpiresAt: data.packExpiresAt, classOnly: !!data.classOnly });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (claimed) {
    const until = claimed.packExpiresAt
      ? new Date(claimed.packExpiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" })
      : null;
    return (
      <div>
        <p className="font-display text-[1.5rem] text-cocoa mb-1">{claimed.value} added</p>
        <p className="text-[0.86rem] text-warm-grey mb-6">
          {until ? `Use ${claimed.classOnly ? "it" : "them"} by ${until}. ` : ""}
          {claimed.classOnly ? "Book that class and it comes off automatically." : "Book any class and they come off automatically."}
        </p>
        <Link
          href="/#timetable"
          className="inline-block px-8 py-3 bg-gold text-cocoa rounded-full text-[0.78rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors"
        >
          Book a class
        </Link>
        <p className="mt-4">
          <Link href="/account/packs" className="text-[0.78rem] font-semibold text-gold hover:text-cocoa underline underline-offset-2">
            See your packs
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="text-left">
      <label htmlFor="gift-code" className="block text-[0.66rem] font-semibold tracking-[0.12em] uppercase text-warm-grey mb-1.5">
        Code
      </label>
      <input
        id="gift-code"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder="BURN-XXXX-XXXX"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        required
        className="w-full px-4 py-3 rounded-xl border border-sand bg-cream text-cocoa text-[1rem] font-semibold tracking-[0.12em] outline-none focus:border-gold"
      />
      {error && <p className="text-[0.8rem] text-ember mt-2">{error}</p>}
      <button
        type="submit"
        disabled={busy || code.trim().length < 6}
        className="w-full mt-4 py-3 bg-gold text-cocoa rounded-full text-[0.78rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors disabled:opacity-50"
      >
        {busy ? "Claiming…" : "Claim"}
      </button>
    </form>
  );
}
