"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CheckoutModal from "@/components/checkout/checkout-modal";

/** Opens the usual checkout for a gift card the studio set up. */
export function GiftPayButton({ id, token, price }: { id: string; token: string; price: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full px-8 py-3.5 bg-gold text-cocoa rounded-full text-[0.8rem] font-semibold tracking-[0.06em] uppercase hover:bg-wheat transition-colors"
      >
        Pay {price}
      </button>
      {open && (
        <CheckoutModal
          type="gift_card"
          giftRequest={{ id, token }}
          profileId=""
          onClose={() => setOpen(false)}
          onSuccess={() => router.push(`/gift/thanks?id=${id}&t=${token}`)}
        />
      )}
    </>
  );
}
