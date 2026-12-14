import { unstable_cache } from "next/cache";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRICING_COLUMNS } from "@/lib/pricing";
import { SCHEDULE_RULE_COLUMNS } from "@/lib/schedule-rules";
import type { Class, Instructor, PackTier, MembershipTier, StudioEvent } from "@/lib/types";
import type { Promotion } from "@/lib/promotions";
import type { GiftCardTier, GiftableClass } from "@/lib/gift-cards";

/**
 * Cached reads of what the public site shows and the studio rarely changes:
 * the studio's classes, instructors, prices, promotions, gift cards, events
 * and the shape of the timetable.
 *
 * Why: on Supabase Free every request costs a trip through the gateway and
 * PostgREST on a machine that is short of memory. Before this, the home page
 * made 13 calls on every visit and the timetable 4, nearly all for data that
 * changes a few times a month (measured 2026-12-14).
 *
 * How it stays fresh:
 * - forma-admin calls POST /api/revalidate after it saves any of these
 *   tables, which drops this studio's entries straight away.
 * - Every entry also expires after an hour, in case that call is missed.
 *
 * What is never cached here: booking counts and places left, anything about
 * the signed-in member, and anything that sets what Stripe charges (checkout
 * reads the promotion and prices live).
 *
 * The loaders throw on a database error so a failed read is never cached;
 * while Supabase is down the site keeps serving the last good copy.
 */

const REVALIDATE_SECONDS = 60 * 60;

/** The one tag for everything below, per studio. forma-admin revalidates it. */
export function publicDataTag(studioId: string): string {
  return `public-data:${studioId}`;
}

/**
 * A client with no session, so a cached result is exactly what a visitor is
 * allowed to see under RLS, whoever's request filled the cache.
 */
function visitorClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function cachedPerStudio<A extends string[], R>(
  name: string,
  load: (studioId: string, ...args: A) => Promise<R>
): (studioId: string, ...args: A) => Promise<R> {
  return (studioId, ...args) =>
    unstable_cache(() => load(studioId, ...args), [name, studioId, ...args], {
      tags: [publicDataTag(studioId)],
      revalidate: REVALIDATE_SECONDS,
    })();
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`[public-data] ${what}: ${res.error.message}`);
  return res.data as T;
}

// ---------------------------------------------------------------------------
// Home page
// ---------------------------------------------------------------------------

export interface HomeCatalogue {
  classes: Class[];
  instructors: Instructor[];
  packTiers: PackTier[];
  membershipTiers: MembershipTier[];
  firstClassFreeEnabled: boolean;
}

export const getHomeCatalogue = cachedPerStudio("home-catalogue", async (studioId): Promise<HomeCatalogue> => {
  const db = visitorClient();
  const [classes, instructors, packTiers, membershipTiers, studio] = await Promise.all([
    db.from("classes").select("*").eq("studio_id", studioId).order("price_pence", { ascending: false }),
    db.from("instructors").select("*").eq("studio_id", studioId).is("archived_at", null)
      .eq("show_on_site", true).order("created_at"),
    db.from("pack_tiers").select("*").eq("studio_id", studioId).eq("is_active", true)
      .order("price_pence", { ascending: false }),
    db.from("membership_tiers").select("*").eq("studio_id", studioId).eq("is_active", true)
      .order("price_pence", { ascending: true }),
    db.from("studios").select("first_class_free_enabled").eq("id", studioId).single(),
  ]);
  return {
    classes: must(classes, "classes") ?? [],
    instructors: must(instructors, "instructors") ?? [],
    packTiers: must(packTiers, "pack_tiers") ?? [],
    membershipTiers: must(membershipTiers, "membership_tiers") ?? [],
    firstClassFreeEnabled: must(studio, "studios")?.first_class_free_enabled ?? false,
  };
});

/**
 * Published, not cancelled events from `fromDate` on. Keyed by the date, so
 * yesterday's event drops off at midnight without waiting for a revalidate.
 */
export const getUpcomingEvents = cachedPerStudio(
  "upcoming-events",
  async (studioId, fromDate: string, limit: string): Promise<StudioEvent[]> => {
    const res = await visitorClient()
      .from("events")
      .select("*")
      .eq("studio_id", studioId)
      .eq("is_published", true)
      .is("cancelled_at", null)
      .gte("event_date", fromDate)
      .order("event_date")
      .order("start_time", { nullsFirst: true })
      .limit(Number(limit));
    return must(res, "events") ?? [];
  }
);

// ---------------------------------------------------------------------------
// Promotions (display only: checkout reads the promotion live)
// ---------------------------------------------------------------------------

const getUnfinishedPromotions = cachedPerStudio("promotions", async (studioId): Promise<Promotion[]> => {
  const res = await createAdminClient()
    .from("promotions")
    .select("id, name, starts_at, ends_at, pack_discount_percent, pack_discount_pence")
    .eq("studio_id", studioId)
    .gt("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: false });
  return must(res, "promotions") ?? [];
});

/**
 * The promotion running right now, for the banner and the crossed-out prices.
 * The list is cached; which one is running is worked out on every request, so
 * a promotion still switches on and off at exactly its start and end.
 * Any error means "no promotion", as before.
 */
export async function getActivePromotionForDisplay(studioId: string): Promise<Promotion | null> {
  try {
    const now = new Date().toISOString();
    const promos = await getUnfinishedPromotions(studioId);
    return promos.find((p) => p.starts_at <= now && p.ends_at > now) ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Gift cards (display only: the purchase reads the tier and price live)
// ---------------------------------------------------------------------------

export const getGiftCatalogue = cachedPerStudio(
  "gift-catalogue",
  async (studioId): Promise<{ tiers: GiftCardTier[]; classes: GiftableClass[] }> => {
    const db = createAdminClient();
    const [tiers, classes] = await Promise.all([
      db.from("gift_card_tiers")
        .select("id, name, credits, price_pence, priced_by_class, pack_validity_days, claim_months")
        .eq("studio_id", studioId)
        .eq("is_active", true)
        .or("price_pence.not.is.null,priced_by_class.eq.true")
        .order("sort_order"),
      db.from("classes").select("id, name, price_pence").eq("studio_id", studioId).order("name"),
    ]);
    return {
      tiers: must(tiers, "gift_card_tiers") ?? [],
      classes: ((must(classes, "classes") ?? []) as GiftableClass[]).map((c) => ({
        ...c,
        name: c.name.replace(/\s+/g, " ").trim(),
      })),
    };
  }
);

// ---------------------------------------------------------------------------
// Timetable shape: slots, skipped dates and holidays (never booking counts)
// ---------------------------------------------------------------------------

/**
 * Every active slot with its class, instructor and parent rule, as
 * /api/timetable and the instructor cards need them.
 */
export const getActiveSlots = cachedPerStudio("active-slots", async (studioId) => {
  const res = await visitorClient()
    .from("schedule")
    .select(`
      id,
      day_of_week,
      start_time,
      end_time,
      rule_id,
      instructor_id,
      classes!inner(name, slug, duration_mins, capacity, ${PRICING_COLUMNS}),
      instructors!inner(name),
      schedule_rules(${SCHEDULE_RULE_COLUMNS})
    `)
    .eq("studio_id", studioId)
    .eq("is_active", true)
    .order("start_time");
  return (must(res, "schedule") ?? []) as Record<string, unknown>[];
});

/** Skipped dates and studio holidays touching [from, to]. */
export const getClosures = cachedPerStudio("closures", async (studioId, from: string, to: string) => {
  const db = createAdminClient();
  const [exceptions, holidays] = await Promise.all([
    db.from("schedule_exceptions").select("schedule_id, date").eq("studio_id", studioId)
      .gte("date", from).lte("date", to),
    db.from("studio_holidays").select("start_date, end_date, start_time, end_time").eq("studio_id", studioId)
      .lte("start_date", to).gte("end_date", from),
  ]);
  return {
    exceptions: (must(exceptions, "schedule_exceptions") ?? []) as { schedule_id: string; date: string }[],
    holidays: (must(holidays, "studio_holidays") ?? []) as {
      start_date: string;
      end_date: string;
      start_time: string | null;
      end_time: string | null;
    }[],
  };
});

/** Who runs the studio (owner or admin), for the "Founder" label. */
export const getStudioOwnerIds = cachedPerStudio("owner-ids", async (studioId): Promise<string[]> => {
  const res = await createAdminClient()
    .from("studio_memberships")
    .select("profile_id")
    .eq("studio_id", studioId)
    .in("role", ["owner", "admin"]);
  return ((must(res, "studio_memberships") ?? []) as { profile_id: string }[]).map((o) => o.profile_id);
});
