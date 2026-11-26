import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/gift/:id/status?t=<access token> — has this gift card been paid?
 *
 * For the checkout screen to watch a guest's payment go through. The access
 * token only ever goes to the buyer, so this tells nobody else anything.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = request.nextUrl.searchParams.get("t");
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(token).success) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { data } = await createAdminClient()
    .from("gift_cards")
    .select("status")
    .eq("id", id)
    .eq("access_token", token)
    .maybeSingle();
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ status: data.status }, { headers: { "Cache-Control": "no-store" } });
}
