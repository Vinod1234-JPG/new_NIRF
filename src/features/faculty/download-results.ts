/** Saves a file response from the server under the name the server gave it. */
export async function saveDownload(res: Response, fallbackName: string): Promise<string> {
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Saves the calculated sheets of a module as an Excel file with plain values (Faculty accounts). */
export async function downloadModuleResults(moduleCode: string, cycleId: string): Promise<string> {
  const qs = new URLSearchParams({ action: "results_workbook", module: moduleCode });
  if (cycleId) qs.set("cycle", cycleId);
  const res = await fetch(`/api/portal?${qs.toString()}`, { cache: "no-store" });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || "The results could not be downloaded.");
  }
  return saveDownload(res, `${moduleCode}_Results.xlsx`);
}
