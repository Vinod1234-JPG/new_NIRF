import { Fraunces, Inter_Tight } from "next/font/google";

// Landing-only typefaces. JetBrains Mono is already provided globally via
// --font-jetbrains in the root layout, so it is reused for numerals/codes.
export const landingDisplay = Fraunces({
  subsets: ["latin"],
  variable: "--lp-font-display",
  display: "swap",
  axes: ["opsz"],
});

export const landingSans = Inter_Tight({
  subsets: ["latin"],
  variable: "--lp-font-sans",
  display: "swap",
});
