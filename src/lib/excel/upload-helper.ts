const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface BufferedExcelFile {
  name: string;
  blob: Blob;
}

/**
 * Snapshots a browser File into an in-memory Blob so OneDrive AutoSave or Excel file locks
 * cannot trigger Chrome's ERR_UPLOAD_FILE_CHANGED / net::ERR_FAILED mid-upload.
 * Accepts .xlsx, .xlsm, and binary/OLE2 .xls workbooks cleanly so the server can unlock/convert them.
 */
export async function snapshotExcelFileAsBlob(file: File): Promise<BufferedExcelFile> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch (err) {
    const reason = err instanceof Error ? err.message : "";
    throw new Error(
      `Unable to read "${file.name}" from disk${reason ? ` (${reason})` : ""}. If it is open in Excel/OneDrive, wait a moment or save it first and try again.`
    );
  }

  if (bytes.byteLength < 4) {
    throw new Error(`"${file.name}" is empty or corrupted. Choose a valid Excel file.`);
  }
  if (bytes.byteLength > 10 * 1024 * 1024) {
    throw new Error("Uploaded workbook exceeds maximum 10 MiB limit.");
  }

  return {
    name: file.name,
    blob: new Blob([bytes], { type: file.type || XLSX_MIME }),
  };
}

function isRetryableNetworkOrGatewayError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "TimeoutError" || err.name === "AbortError") return false;
  return /failed to fetch|network|load failed|err_failed|fetch/i.test(err.message);
}

/**
 * Sends a FormData POST request using a fresh FormData builder per attempt so transient
 * network resets retry automatically without Chrome upload-stream failures.
 */
export async function postFormDataWithRetry(
  url: string,
  buildFormData: () => FormData,
  options?: { timeoutMs?: number; maxRetries?: number }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 60000;
  const maxRetries = options?.maxRetries ?? 1;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        body: buildFormData(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 750));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt < maxRetries && isRetryableNetworkOrGatewayError(err)) {
        await new Promise((r) => setTimeout(r, 750));
        continue;
      }
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new Error("Server took longer than 60s to process the workbook. Try uploading files one at a time.");
      }
      if (isRetryableNetworkOrGatewayError(err)) {
        throw new Error(
          "Network connection dropped while uploading the Excel file. Ensure the file isn't locked by OneDrive/Excel sync and try again."
        );
      }
      throw err;
    }
  }

  throw new Error("Excel upload failed after retry.");
}

export interface ModuleUploadResponseBody {
  ok?: boolean;
  error?: string;
  module?: { code?: string };
  categories?: Array<{ id?: string; module?: string; name?: string; view?: string }>;
  importedCount?: number;
  replacedCount?: number;
  skippedDuplicates?: number;
  cleanedDuplicates?: number;
  importWarning?: string | null;
  approvalStage?: string;
}

/** Reads an upload HTTP response safely even if a gateway returns empty or non-JSON text. */
export async function parseUploadJsonResponse(
  res: Response,
  fallbackLabel = "Upload failed"
): Promise<{
  ok: boolean;
  data: ModuleUploadResponseBody;
  errorMessage: string | null;
}> {
  const rawText = await res.text().catch(() => "");
  let data: ModuleUploadResponseBody = {};
  try {
    data = rawText ? (JSON.parse(rawText) as ModuleUploadResponseBody) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const errorMessage =
      typeof data.error === "string" && data.error.trim()
        ? data.error
        : rawText && !rawText.trim().startsWith("<")
        ? rawText.trim().slice(0, 180)
        : `${fallbackLabel} (HTTP ${res.status})`;
    return { ok: false, data, errorMessage };
  }
  return { ok: true, data, errorMessage: null };
}
