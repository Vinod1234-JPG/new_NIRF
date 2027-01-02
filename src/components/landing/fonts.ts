import localFont from "next/font/local";

// The font files are part of the project, so a build does not depend on reaching Google Fonts.
// Letters outside basic Latin (for example the rupee sign) are in fonts-latin-ext.css. The options
// must be written out for each font: Next.js reads them without running the code.

export const playfairDisplay = localFont({
  src: [
    { path: "../../assets/fonts/playfair-display-latin.woff2", weight: "500 700", style: "normal" },
    { path: "../../assets/fonts/playfair-display-italic-latin.woff2", weight: "500 700", style: "italic" },
  ],
  declarations: [
    { prop: "font-family", value: "Playfair Display" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-playfair",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

export const cormorantGaramond = localFont({
  src: [
    { path: "../../assets/fonts/cormorant-garamond-italic-latin.woff2", weight: "500 600", style: "italic" },
  ],
  declarations: [
    { prop: "font-family", value: "Cormorant Garamond" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-cormorant",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

export const interSans = localFont({
  src: [
    { path: "../../assets/fonts/inter-latin.woff2", weight: "400 700", style: "normal" },
  ],
  declarations: [
    { prop: "font-family", value: "Inter" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-inter",
  display: "swap",
  adjustFontFallback: "Arial",
});

export const jetbrainsMono = localFont({
  src: [
    { path: "../../assets/fonts/jetbrains-mono-latin.woff2", weight: "400 600", style: "normal" },
  ],
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-jetbrains",
  display: "swap",
  adjustFontFallback: "Arial",
});
