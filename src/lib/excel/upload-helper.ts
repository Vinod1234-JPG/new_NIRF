const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface BufferedExcelFile {
  name: string;
  blob: Blob;
}

function isOle2Header(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

/**
 * Snapshots a browser File into an in-memory Blob so OneDrive AutoSave or Excel file locks
 * cannot trigger Chrome's ERR_UPLOAD_FILE_CHANGED / net::ERR_FAILED mid-upload, while also
 * catching password-protected / DRM-encrypted / legacy .xls / non-XLSX files before upload.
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

  if (bytes.byteLength > 10 * 1024 * 1024) {
    throw new Error("Uploaded workbook exceeds maximum 10 MiB limit.");
  }

  const head = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength));
  if (isOle2Header(head)) {
    throw new Error(
      "This workbook is password-protected / DRM-encrypted or saved in legacy Excel 97-2003 (.xls) binary format. Open it in Excel, remove protection or Save As an unencrypted Excel Workbook (.xlsx), and upload again."
    );
  }
  if (head.length < 4 || head[0] !== 0x50 || head[1] !== 0x4b) {
    throw new Error(
      "This file is not a valid unencrypted .xlsx workbook. Save As an Excel Workbook (.xlsx) and upload again."
    );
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
