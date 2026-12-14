import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { getStudioId } from "@/lib/studio-context";
import { publicDataTag } from "@/lib/public-data";

/**
 * POST /api/revalidate
 *
 * forma-admin calls this after it saves anything the public site caches
 * (classes, instructors, prices, promotions, gift cards, events, the
 * timetable, holidays, studio settings). It drops this studio's cached copy
 * so the next visitor sees the change straight away. See lib/public-data.ts.
 *
 * Authenticated with INTERNAL_EMAIL_SECRET, the secret the two apps already
 * share. Only ever refreshes this deployment's own studio.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.INTERNAL_EMAIL_SECRET;
  if (!secret) {
    console.error("[revalidate] INTERNAL_EMAIL_SECRET not set");
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const studioId = await getStudioId();
  // Expire now rather than serving the old copy once more: the person who
  // just saved is usually the next one to look.
  revalidateTag(publicDataTag(studioId), { expire: 0 });
  return NextResponse.json({ revalidated: true });
}
