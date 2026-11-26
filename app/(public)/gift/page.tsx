import Link from "next/link";
import { getUser } from "@/lib/auth";
import GiftClaimForm from "@/components/gift/gift-claim-form";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Claim a gift card | Burn Mat Studio",
};

export default async function GiftClaimPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code = "" } = await searchParams;
  const user = await getUser();
  const here = `/gift${code ? `?code=${encodeURIComponent(code)}` : ""}`;

  return (
    <section className="pt-28 pb-20 px-5 md:px-10 max-w-[520px] mx-auto text-center">
      <div className="bg-white border border-sand rounded-2xl p-8">
        <p className="text-[0.66rem] font-semibold tracking-[0.2em] uppercase text-gold mb-2">Gift card</p>
        <h1 className="font-display text-[2rem] font-semibold text-cocoa leading-tight mb-2">Claim your classes</h1>
        <p className="text-[0.88rem] text-warm-grey mb-6 leading-relaxed">
          Enter the code from your voucher. The classes go straight onto your account and work for any class on the timetable.
        </p>

        {user ? (
          <GiftClaimForm initialCode={code} />
        ) : (
          <>
            <Link
              href={`/login?next=${encodeURIComponent(here)}`}
              className="inline-block px-8 py-3 bg-gold text-cocoa rounded-full text-[0.78rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors"
            >
              Log in to claim
            </Link>
            <p className="text-[0.78rem] text-warm-grey mt-4">
              New to Burn?{" "}
              <Link href={`/signup?next=${encodeURIComponent(here)}`} className="font-semibold text-gold hover:text-cocoa underline underline-offset-2">
                Create an account
              </Link>{" "}
              first. It takes a minute.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
