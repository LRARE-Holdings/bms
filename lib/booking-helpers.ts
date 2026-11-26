import { createAdminClient } from "@/lib/supabase/admin";
import {
  SCHEDULE_RULE_COLUMNS,
  normaliseRule,
  slotRunsOn,
  isSlotInHoliday,
  type HolidayWindow,
} from "@/lib/schedule-rules";

const BOOKING_CUTOFF_MINS = 30;
const DEFAULT_MAX_CAPACITY = 10;
const UK_TIMEZONE = "Europe/London";

/**
 * Get the current date/time in the UK timezone.
 * Vercel servers run in UTC — this ensures cutoff and horizon
 * calculations use UK local time (handles GMT/BST automatically).
 */
function nowUK(): Date {
  const ukString = new Date().toLocaleString("en-GB", { timeZone: UK_TIMEZONE });
  // en-GB format: "31/03/2026, 11:00:00" → parse back to Date
  const [datePart, timePart] = ukString.split(", ");
  const [day, month, year] = datePart.split("/");
  const [h, m, s] = timePart.split(":");
  return new Date(+year, +month - 1, +day, +h, +m, +s);
}

/**
 * Get the max capacity for a class. Falls back to DEFAULT_MAX_CAPACITY
 * if no max_capacity column exists on the classes table.
 */
export async function getClassCapacity(
  studioId: string,
  classId: string
): Promise<number> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("classes")
    .select("capacity")
    .eq("id", classId)
    .eq("studio_id", studioId)
    .single();

  return data?.capacity ?? DEFAULT_MAX_CAPACITY;
}

/**
 * Validate that the booking date falls on the correct day of week for the schedule slot.
 * day_of_week uses 0=Monday schema.
 *
 * @deprecated Weekday alone is not enough — it lets a fortnightly or monthly
 * class be booked on a week it does not run. Use `slotIsBookableOn`.
 */
export function validateBookingDay(
  scheduleDayOfWeek: number,
  date: string
): boolean {
  const d = new Date(date + "T00:00:00");
  const jsDow = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const schemaDow = jsDow === 0 ? 6 : jsDow - 1; // Convert to 0=Mon, 6=Sun
  return schemaDow === scheduleDayOfWeek;
}

/**
 * Check if a booking date is beyond the current booking horizon.
 * The timetable is released monthly, with next month opening 2 weeks before
 * its first day — so within that early-release window the horizon extends
 * to the end of next month.
 * Uses UK timezone so the horizon boundary aligns with the studio's local date.
 */
export function isBeyondBookingHorizon(date: string): boolean {
  const now = nowUK();
  const earlyRelease = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  earlyRelease.setDate(earlyRelease.getDate() - 14);
  const monthsAhead = now >= earlyRelease ? 2 : 1;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + monthsAhead, 0);
  const y = lastDay.getFullYear();
  const m = String(lastDay.getMonth() + 1).padStart(2, "0");
  const d = String(lastDay.getDate()).padStart(2, "0");
  return date > `${y}-${m}-${d}`;
}

/**
 * Check if a class slot is past the booking cutoff.
 * Class start_time is stored as UK local time (e.g. "18:00"),
 * so we compare against the current UK time.
 */
export function isBookingClosed(startTime: string, date: string): boolean {
  const [h, m] = startTime.split(":").map(Number);
  // Build a Date representing the class start in UK local time
  const [year, month, day] = date.split("-").map(Number);
  const classStart = new Date(year, month - 1, day, h, m, 0, 0);
  const cutoff = new Date(classStart.getTime() - BOOKING_CUTOFF_MINS * 60_000);
  return nowUK() >= cutoff;
}

/**
 * Check if a class instance is skipped (has a schedule_exception) or falls
 * within a studio holiday. Returns true if the class should not be bookable.
 *
 * `slotStartTime` decides whether a *partial-day* holiday covers this class.
 * Without it every holiday was treated as a full-day closure, so a two-hour
 * closure blocked the whole day here while forma-admin only cancelled the
 * classes starting inside the window.
 */
export async function isClassSkipped(
  supabase: ReturnType<typeof createAdminClient>,
  studioId: string,
  scheduleId: string,
  date: string,
  slotStartTime: string
): Promise<boolean> {
  const [{ data: exception }, { data: holidays }] = await Promise.all([
    supabase
      .from("schedule_exceptions")
      .select("id")
      .eq("studio_id", studioId)
      .eq("schedule_id", scheduleId)
      .eq("date", date)
      .maybeSingle(),
    supabase
      .from("studio_holidays")
      .select("start_date, end_date, start_time, end_time")
      .eq("studio_id", studioId)
      .lte("start_date", date)
      .gte("end_date", date),
  ]);

  if (exception) return true;
  return isSlotInHoliday(
    (holidays ?? []) as HolidayWindow[],
    date,
    slotStartTime
  );
}

/**
 * The columns every booking route must select from `schedule` so the recurrence
 * check below has what it needs.
 */
export const BOOKABLE_SLOT_COLUMNS = `start_time, class_id, day_of_week, schedule_rules(${SCHEDULE_RULE_COLUMNS})`;

/**
 * Does this slot actually run on this date?
 *
 * Replaces the old `validateBookingDay`, which compared weekday only. A
 * fortnightly or monthly class passed that check on every one of its weekdays,
 * so the site accepted — and charged for — bookings on dates the class does not
 * run. It also accepted bookings against a rule that had been paused.
 */
export function slotIsBookableOn(
  slot: { day_of_week: number; schedule_rules?: unknown },
  date: string
): boolean {
  return slotRunsOn(
    { day_of_week: slot.day_of_week, rule: normaliseRule(slot.schedule_rules) },
    date
  );
}

/**
 * Get the current confirmed booking count for a slot on a specific date.
 */
export async function getBookingCount(
  supabase: ReturnType<typeof createAdminClient>,
  scheduleId: string,
  date: string,
  studioId: string
): Promise<number> {
  const { count } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("schedule_id", scheduleId)
    .eq("date", date)
    .eq("status", "confirmed")
    .eq("studio_id", studioId);

  return count ?? 0;
}

/**
 * Atomically decrement pack credits by 1.
 *
 * When a classId is provided, packs whose pack_tier excludes that class are
 * skipped. Packs with a null pack_tier_id (legacy or manually-issued credits)
 * are always eligible. Packs whose valid_from is after the class date are
 * skipped too — the database refuses that booking anyway.
 *
 * Returns ok=false with a reason when nothing can be decremented so the caller
 * can distinguish "no credits at all" from "credits exist but none cover this
 * class".
 */
export type EligiblePackResult =
  | { ok: true; packId: string }
  | { ok: false; reason: "no_credits" | "class_excluded" };

/**
 * Pick which pack should pay for a booking, without touching it.
 *
 * Choosing and charging used to happen in one step, which meant a credit was
 * already spent by the time the booking insert ran — and if that insert failed,
 * the caller had to remember to put the credit back. Callers now pick the pack,
 * write the booking with `class_pack_id` on it, then call `spend_pack_credit`.
 * A failed insert costs nothing, and the ledger can name the booking that spent
 * the credit.
 */
export async function findEligiblePack(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string,
  studioId: string,
  classId: string | null,
  classDate: string
): Promise<EligiblePackResult> {
  const excludedTierIds = classId
    ? await getExcludedPackTierIds(supabase, classId)
    : [];

  // Pull the user's valid packs in age order; we filter eligibility in JS
  // so we don't have to fight PostgREST's OR/IN syntax for the exclusion list.
  const { data: packs } = await supabase
    .from("class_packs")
    .select("id, credits_remaining, pack_tier_id, only_class_id")
    .eq("profile_id", userId)
    .eq("studio_id", studioId)
    .gt("credits_remaining", 0)
    .gt("expires_at", new Date().toISOString())
    .or(`valid_from.is.null,valid_from.lte.${classDate}`)
    .order("purchased_at", { ascending: true });

  if (!packs || packs.length === 0) {
    return { ok: false, reason: "no_credits" };
  }

  const eligiblePack = packs.find((p) => {
    // A single-class gift card's pack pays for that class only.
    const onlyClass = p.only_class_id as string | null;
    if (onlyClass && onlyClass !== classId) return false;
    const tierId = p.pack_tier_id as string | null;
    if (!tierId) return true;
    return !excludedTierIds.includes(tierId);
  });

  if (!eligiblePack) {
    return { ok: false, reason: "class_excluded" };
  }

  return { ok: true, packId: eligiblePack.id as string };
}

/**
 * Charge one credit to a specific pack.
 *
 * The database function locks the pack row, so two bookings racing for a
 * member's last credit can no longer both win — which the previous
 * read-then-write with a retry loop could not fully prevent. It also records the
 * debit against this booking in `credit_transactions`.
 */
export async function spendPackCredit(
  supabase: ReturnType<typeof createAdminClient>,
  packId: string,
  bookingId: string
): Promise<boolean> {
  const { error } = await supabase.rpc("spend_pack_credit", {
    p_pack_id: packId,
    p_booking_id: bookingId,
  });

  if (error) {
    console.error(`spend_pack_credit failed for pack ${packId}:`, error.message);
    return false;
  }
  return true;
}

async function getExcludedPackTierIds(
  supabase: ReturnType<typeof createAdminClient>,
  classId: string
): Promise<string[]> {
  const { data } = await supabase
    .from("pack_tier_excluded_classes")
    .select("pack_tier_id")
    .eq("class_id", classId);

  return (data ?? []).map((row) => row.pack_tier_id as string);
}

/**
 * Return the credit a cancelled booking spent.
 *
 * The database owns this now, because forma-admin cancels bookings too and the
 * two apps had drifted into returning credits to different packs. It goes back
 * to the pack the booking actually charged, revives that pack if it has since
 * expired, and refuses to pay out twice for one booking.
 *
 * What it replaced picked the member's oldest unexpired pack and gave up
 * silently if that pack happened to be full, which is why members were reporting
 * cancellations that never credited them back.
 */
export async function restorePackCredit(
  supabase: ReturnType<typeof createAdminClient>,
  bookingId: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc("restore_pack_credit_for_booking", {
    p_booking_id: bookingId,
  });

  if (error) {
    console.error(`restore_pack_credit_for_booking failed for ${bookingId}:`, error.message);
    return false;
  }

  if (data !== "refunded" && data !== "already_refunded") {
    console.warn(`Credit not returned for booking ${bookingId}: ${data}`);
    return false;
  }

  return true;
}
