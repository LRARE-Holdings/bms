import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/gift/:id/voucher — the voucher PDF, for the person who bought it.
 *
 * A signed-in buyer: RLS only returns a gift card to its buyer (or whoever
 * claimed it), so the lookup doubles as the permission check. A guest buyer
 * (no account) passes the card's private access token as ?t=. The PDF itself
 * is rendered by forma-admin, the same file its emails attach.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const token = _request.nextUrl.searchParams.get("t");
  let card: { id: string; recipient_name: string; status: string } | null = null;

  if (token) {
    if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(token).success) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { data } = await createAdminClient()
      .from("gift_cards")
      .select("id, recipient_name, status")
      .eq("id", id)
      .eq("access_token", token)
      .maybeSingle();
    card = data;
  } else {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    const { data } = await supabase
      .from("gift_cards")
      .select("id, recipient_name, status")
      .eq("id", id)
      .eq("buyer_profile_id", user.id)
      .maybeSingle();
    card = data;
  }
  if (!card || (card.status !== "paid" && card.status !== "redeemed")) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const base = process.env.FORMA_ADMIN_URL;
  const secret = process.env.INTERNAL_EMAIL_SECRET;
  if (!base || !secret) {
    console.error("[gift/voucher] FORMA_ADMIN_URL or INTERNAL_EMAIL_SECRET not set");
    return NextResponse.json({ error: "Voucher unavailable" }, { status: 503 });
  }

  const res = await fetch(`${base}/api/internal/gift-voucher?id=${encodeURIComponent(card.id)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    cache: "no-store",
  });
  if (!res.ok) return NextResponse.json({ error: "Voucher unavailable" }, { status: 502 });

  const name = String(card.recipient_name).replace(/[^\w\s-]/g, "").trim() || "gift";
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Burn gift voucher - ${name}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
