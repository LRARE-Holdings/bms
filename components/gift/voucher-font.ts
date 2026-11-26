import localFont from "next/font/local";

/**
 * The exact font the voucher PDF is drawn with (forma-admin
 * lib/gift-cards/assets). The site itself only loads upright Cormorant, so
 * without this the browser fakes the italic: it looks different from the
 * PDF and runs wider, which made names clip in the preview that fit on paper.
 * Scoped to the voucher preview so the rest of the site is unchanged.
 */
export const voucherFont = localFont({
  src: "./CormorantGaramond_600SemiBold_Italic.ttf",
  weight: "600",
  style: "italic",
  display: "swap",
  preload: false,
});
