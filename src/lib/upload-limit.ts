import { NextResponse } from "next/server";

/** Workbooks are capped at 10 MiB; allow a little extra for the multipart form fields. */
export const MAX_UPLOAD_REQUEST_BYTES = 10 * 1024 * 1024 + 256 * 1024;

/**
 * Rejects oversized uploads with a clear 413 before the body is parsed,
 * instead of letting FormData parsing fail with a generic 500.
 */
export function rejectOversizedUpload(request: Request): NextResponse | null {
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_REQUEST_BYTES) {
    return NextResponse.json(
      { error: "The workbook is larger than the 10 MB upload limit. Remove unused sheets or rows and try again." },
      { status: 413 }
    );
  }
  return null;
}

/** Parses multipart form data, returning a 413/400 response instead of throwing. */
export async function readUploadForm(
  request: Request
): Promise<{ form: FormData; response: null } | { form: null; response: NextResponse }> {
  const tooLarge = rejectOversizedUpload(request);
  if (tooLarge) return { form: null, response: tooLarge };
  try {
    return { form: await request.formData(), response: null };
  } catch {
    return {
      form: null,
      response: NextResponse.json(
        { error: "The upload could not be read. Check the file is under 10 MB and try again." },
        { status: 400 }
      ),
    };
  }
}
