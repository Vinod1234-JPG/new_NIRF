import { describe, expect, it } from "vitest";
import { planDeduplicatedBulkInsert } from "@/features/portal/custom-modules-server";

const dept = "dept-mech";
const old = (id: string, date: string, ref: string, amt: number) => ({
  id,
  department_id: dept,
  values: { department: "Mechanical", amount: amt, receipt_date: date, voucher: ref, funding: "Others" },
});
const incoming = (date: string, ref: string, amt: number) => ({
  departmentId: dept,
  values: { department: "Mechanical", amount: amt, receipt_date: date, voucher: ref, funding: "Others" },
});

describe("Re-uploading a sheet whose date cells now hold two dates", () => {
  const existing = [
    old("r1", "2025-02-15", "000085 and 000110", 50000),
    old("r2", "2024-03-23", "000036 and000053", 50000),
    old("r3", "2023-05-13", "461901 and 461999", 50000),
  ];
  const sheet = [
    incoming("15/2/2025,06/09/2025", "000085 and 000110", 50000),
    incoming("23/03/2024,18/07/2024", "000036 and000053", 50000),
    incoming("13/05/2023, 19/04/2023", "461901 and 461999", 50000),
  ];

  it("inserts the full rows and archives the old one-date copies (no duplicates)", () => {
    const plan = planDeduplicatedBulkInsert(existing, sheet);
    expect(plan.itemsToInsert).toHaveLength(3);
    expect(plan.supersededIds.sort()).toEqual(["r1", "r2", "r3"]);
  });

  it("re-uploading again after that changes nothing", () => {
    const after = sheet.map((s, i) => ({ id: "n" + i, department_id: dept, values: s.values }));
    const plan = planDeduplicatedBulkInsert(after, sheet);
    expect(plan.itemsToInsert).toHaveLength(0);
    expect(plan.supersededIds).toEqual([]);
  });

  it("keeps an old row when any other field differs", () => {
    const plan = planDeduplicatedBulkInsert(
      [old("r1", "2025-02-15", "000085 and 000110", 40000)],
      [incoming("15/2/2025,06/09/2025", "000085 and 000110", 50000)]
    );
    expect(plan.supersededIds).toEqual([]);
  });

  it("keeps an old row whose date is not one of the new dates", () => {
    const plan = planDeduplicatedBulkInsert(
      [old("r1", "2025-01-01", "000085 and 000110", 50000)],
      [incoming("15/2/2025,06/09/2025", "000085 and 000110", 50000)]
    );
    expect(plan.supersededIds).toEqual([]);
  });
});
