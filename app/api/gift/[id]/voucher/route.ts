import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/gift/:id/voucher — the voucher PDF, for the person who bought it.
 *
 * RLS only returns a gift card to its buyer (or whoever claimed it), so the
 * lookup doubles as the permission check. The PDF itself is rendered by
 * forma-admin, the same file its emails attach.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: card } = await supabase
    .from("gift_cards")
    .select("id, recipient_name, status")
    .eq("id", id)
    .eq("buyer_profile_id", user.id)
    .maybeSingle();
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
