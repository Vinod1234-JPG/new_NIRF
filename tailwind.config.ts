import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/features/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        canvas: "var(--bg-app)",
        surface: "var(--bg-card)",
        "surface-hover": "#F7F9F8",
        border: "var(--border-light)",
        "border-subtle": "var(--border-subtle)",
        forest: {
          50: "var(--brand-50)",
          100: "var(--brand-100)",
          200: "var(--brand-200)",
          300: "var(--brand-300)",
          400: "var(--brand-400)",
          500: "var(--brand-500)",
          600: "var(--brand-600)",
          700: "var(--brand-700)",
          800: "var(--brand-800)",
          900: "var(--brand-900)",
          950: "var(--brand-950)",
        },
        primary: {
          DEFAULT: "var(--brand-800)",
          hover: "var(--brand-900)",
          active: "var(--brand-950)",
          subtle: "var(--brand-50)",
          foreground: "#FFFFFF",
        },
        accent: {
          DEFAULT: "var(--brand-600)",
          hover: "var(--brand-700)",
          active: "var(--brand-800)",
          subtle: "var(--brand-50)",
          foreground: "#FFFFFF",
        },
        "text-main": "#121926",
        "text-primary": "#121926",
        "text-secondary": "#4B5565",
        "text-muted": "#525E70",
        "text-tertiary": "#697586",
        "semantic-success": "#147650",
        "semantic-success-bg": "#ECFDF5",
        "semantic-warning": "#9A5B06",
        "semantic-warning-bg": "#FEF3C7",
        "semantic-error": "#B91C1C",
        "semantic-error-bg": "#FEE2E2",
      },
      fontFamily: {
        sans: ["var(--font-jakarta)", "Plus Jakarta Sans", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains)", "JetBrains Mono", "monospace"],
      },
      borderRadius: {
        "2xl": "16px",
        "3xl": "24px",
        "4xl": "32px",
      },
      boxShadow: {
        donezo: "0 1px 3px rgba(16, 24, 40, 0.04), 0 4px 16px rgba(16, 24, 40, 0.02)",
        "donezo-hover": "0 6px 24px rgba(17, 74, 56, 0.09)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
