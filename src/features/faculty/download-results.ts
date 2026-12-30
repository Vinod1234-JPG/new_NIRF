/** Saves the calculated sheets of a module as an Excel file with plain values (Faculty accounts). */
export async function downloadModuleResults(moduleCode: string, cycleId: string): Promise<string> {
  const qs = new URLSearchParams({ action: "results_workbook", module: moduleCode });
  if (cycleId) qs.set("cycle", cycleId);
  const res = await fetch(`/api/portal?${qs.toString()}`, { cache: "no-store" });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || "The results could not be downloaded.");
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || `${moduleCode}_Results.xlsx`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
