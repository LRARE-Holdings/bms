import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStudioId } from "@/lib/studio-context";
import type { UserRole } from "@/lib/types";

export { getStudioId };

/**
 * The signed-in user's id and email, read from the session token.
 *
 * getClaims() checks the token's signature locally against Supabase's public
 * signing key (cached for a few minutes), so a page no longer waits on a round
 * trip to Supabase Auth just to learn who is asking. On the Free plan that
 * round trip costs 0.5-2s. Until the project's signing keys are switched from
 * the legacy shared secret to an asymmetric key, getClaims() quietly falls
 * back to asking Auth, exactly like getUser() did.
 *
 * Trade-off: a token stays valid until it expires (an hour at most), so this
 * can't see a sign-out or account deletion that happened elsewhere in that
 * hour. Roles still come from studio_memberships on every request, and the
 * routes that take money or change bookings still use auth.getUser().
 */
export type SessionUser = { id: string; email?: string };

/** Looked up once per request however many components ask. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
});

// Layouts and pages both ask; cache() makes it one database call per request.
export const getUserRole = cache(async (): Promise<UserRole | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();

  const studioId = await getStudioId();
  const { data } = await supabase
    .from("studio_memberships")
    .select("role")
    .eq("profile_id", user.id)
    .eq("studio_id", studioId)
    .single();

  return (data?.role as UserRole) ?? null;
});

export async function requireAuth() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(minimumRole: UserRole) {
  const user = await requireAuth();
  const role = await getUserRole();

  const hierarchy: Record<UserRole, number> = {
    member: 0,
    staff: 1,
    admin: 2,
  };

  if (!role || hierarchy[role] < hierarchy[minimumRole]) {
    redirect("/");
  }

  return { user, role };
}
