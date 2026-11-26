/**
 * Gift card claim-by date for the live preview. Same arithmetic as
 * forma-admin lib/gift-cards/dates.ts, which sets the real date at payment:
 * UK calendar days, and adding months stops at the end of a short month
 * (31 Aug + 6 months is 28 Feb). Keep them equal.
 */
export function addMonthsToDate(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const ty = Math.floor(index / 12);
  const tm = index % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${String(tm + 1).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** "26 May 2027" for a YYYY-MM-DD date. */
export function formatGiftDate(date: string): string {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
