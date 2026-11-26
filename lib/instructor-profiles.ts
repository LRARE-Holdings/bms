import { createAdminClient } from "@/lib/supabase/admin";
import { ukDateStr, hasStartedUK } from "@/lib/date-utils";
import {
  SCHEDULE_RULE_COLUMNS,
  normaliseRule,
  slotRunsOn,
  isSlotInHoliday,
  type HolidayWindow,
} from "@/lib/schedule-rules";
import { getInstructorPhotoUrl } from "@/lib/supabase/storage";
import type { Instructor } from "@/lib/types";

/** How far ahead "Teaches" and "Next class" look. */
const LOOKAHEAD_DAYS = 28;

export interface InstructorProfile {
  id: string;
  name: string;
  firstName: string;
  /** The title shown above the name: the instructor's own, else Founder / Instructor. */
  role: string;
  isFounder: boolean;
  photoUrl: string | null;
  bio: string;
  /** Classes on the timetable in the next four weeks, most frequent first. */
  classes: string[];
  /** Weekdays they teach in the next four weeks, 0 = Monday. */
  days: number[];
  next: { date: string; time: string; className: string } | null;
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Everything the instructor cards show, built from data the studio already
 * keeps: the instructor rows, who runs the studio, and the timetable.
 *
 * The timetable is read the same way /api/timetable reads it (rule recurrence,
 * skipped dates and studio holidays), so "Next class" never names a class the
 * timetable itself doesn't show.
 */
export async function getInstructorProfiles(
  studioId: string,
  instructors: Instructor[]
): Promise<InstructorProfile[]> {
  if (instructors.length === 0) return [];

  const admin = createAdminClient();
  const today = ukDateStr();
  const until = addDays(today, LOOKAHEAD_DAYS - 1);

  const [{ data: slots }, { data: exceptions }, { data: holidays }, { data: owners }] =
    await Promise.all([
      admin
        .from("schedule")
        .select(`id, day_of_week, start_time, instructor_id, classes(name), schedule_rules(${SCHEDULE_RULE_COLUMNS})`)
        .eq("studio_id", studioId)
        .eq("is_active", true)
        .in("instructor_id", instructors.map((i) => i.id)),
      admin
        .from("schedule_exceptions")
        .select("schedule_id, date")
        .eq("studio_id", studioId)
        .gte("date", today)
        .lte("date", until),
      admin
        .from("studio_holidays")
        .select("start_date, end_date, start_time, end_time")
        .eq("studio_id", studioId)
        .lte("start_date", until)
        .gte("end_date", today),
      admin
        .from("studio_memberships")
        .select("profile_id")
        .eq("studio_id", studioId)
        // An instructor who also runs the studio is its founder. Burn has no
        // "owner" row (Lucy is an admin), so both roles count.
        .in("role", ["owner", "admin"]),
    ]);

  const skipped = new Set((exceptions ?? []).map((e) => `${e.schedule_id}_${e.date}`));
  const holidayWindows = (holidays ?? []) as HolidayWindow[];
  const ownerIds = new Set((owners ?? []).map((o) => o.profile_id as string));

  type Occurrence = { date: string; time: string; className: string; dow: number };
  const byInstructor = new Map<string, Occurrence[]>();

  for (let i = 0; i < LOOKAHEAD_DAYS; i++) {
    const date = addDays(today, i);
    for (const slot of slots ?? []) {
      const rule = normaliseRule(slot.schedule_rules);
      const dow = slot.day_of_week as number;
      const time = slot.start_time as string;
      if (!slotRunsOn({ day_of_week: dow, rule }, date)) continue;
      if (skipped.has(`${slot.id}_${date}`)) continue;
      if (isSlotInHoliday(holidayWindows, date, time)) continue;
      if (i === 0 && hasStartedUK(date, time)) continue;

      const cls = (Array.isArray(slot.classes) ? slot.classes[0] : slot.classes) as { name: string } | null;
      if (!cls?.name) continue;
      const list = byInstructor.get(slot.instructor_id as string) ?? [];
      list.push({ date, time: time.slice(0, 5), className: cls.name, dow });
      byInstructor.set(slot.instructor_id as string, list);
    }
  }

  const profiles = instructors.map((inst): InstructorProfile => {
    const occ = (byInstructor.get(inst.id) ?? []).sort(
      (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
    );
    const counts = new Map<string, number>();
    for (const o of occ) counts.set(o.className, (counts.get(o.className) ?? 0) + 1);

    return {
      id: inst.id,
      name: inst.name,
      firstName: inst.name.split(" ")[0],
      role: inst.title?.trim() || (inst.profile_id && ownerIds.has(inst.profile_id) ? "Founder" : "Instructor"),
      isFounder: !!inst.profile_id && ownerIds.has(inst.profile_id),
      photoUrl: getInstructorPhotoUrl(inst.photo_url),
      bio: (inst.bio ?? "").trim(),
      classes: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      days: [...new Set(occ.map((o) => o.dow))].sort((a, b) => a - b),
      next: occ[0] ? { date: occ[0].date, time: occ[0].time, className: occ[0].className } : null,
    };
  });

  // Founder first, then the order the studio added people.
  return profiles.sort((a, b) => (a.isFounder ? -1 : 0) - (b.isFounder ? -1 : 0));
}
