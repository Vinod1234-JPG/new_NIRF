import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatDateValue } from "@/lib/format-date";

describe("Dates are shown day/month/year", () => {
  it("formats timestamps as DD/MM/YYYY, never month first", () => {
    const d = new Date(2026, 11, 7, 14, 5); // 7 December 2026, 2:05 PM local
    expect(formatDate(d)).toBe("07/12/2026");
    expect(formatDateTime(d)).toBe("07/12/2026, 02:05 PM");
    expect(formatDateTime(new Date(2026, 0, 3, 0, 9))).toBe("03/01/2026, 12:09 AM");
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not a date")).toBe("—");
  });

  it("shows saved date values as DD/MM/YYYY and leaves anything else as saved", () => {
    expect(formatDateValue("2025-02-15")).toBe("15/02/2025");
    expect(formatDateValue("15/2/2025,06/09/2025")).toBe("15/2/2025,06/09/2025");
    expect(formatDateValue("Continuing")).toBe("Continuing");
    expect(formatDateValue(50000)).toBe("50000");
    expect(formatDateValue(undefined)).toBe("");
  });
});
