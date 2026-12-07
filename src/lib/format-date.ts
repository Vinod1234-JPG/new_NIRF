/**
 * Dates are shown day / month / year everywhere in the portal (Indian format),
 * never the US month / day / year order of the browser default.
 */

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 07/12/2026 */
export function formatDate(value: string | number | Date | null | undefined, fallback = "—"): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** 07/12/2026, 11:23 AM */
export function formatDateTime(value: string | number | Date | null | undefined, fallback = "—"): string {
  const d = toDate(value);
  if (!d) return fallback;
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${formatDate(d)}, ${pad2(h12)}:${pad2(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A saved date value ("2025-02-15") shown as 15/02/2025. Anything else (several dates,
 * "Continuing", "NA") is shown exactly as saved.
 */
export function formatDateValue(value: unknown): string {
  if (typeof value !== "string") return value === null || value === undefined ? "" : String(value);
  const m = value.trim().match(ISO_DATE_ONLY);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}
