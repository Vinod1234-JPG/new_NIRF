import type { CSSProperties } from "react";

export type LandingModule = {
  code: string;
  name: string;
  description: string;
  weight: number;
  count: number;
};

/** CSS custom property per module code — values live in landing.module.css (light + dark). */
const MODULE_VAR: Record<string, string> = {
  TLR: "var(--lp-mod-tlr)",
  RP: "var(--lp-mod-rp)",
  GO: "var(--lp-mod-go)",
  OI: "var(--lp-mod-oi)",
  PR: "var(--lp-mod-pr)",
};

export function moduleColor(code: string): string {
  return MODULE_VAR[code] ?? "var(--lp-accent)";
}

/** Inline style that exposes the module colour as `--mod` to child CSS. */
export function moduleStyle(code: string): CSSProperties {
  return { ["--mod" as string]: moduleColor(code) } as CSSProperties;
}
