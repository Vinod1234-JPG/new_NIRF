import fs from "fs";
import path from "path";
import { getAdminSupabaseClient } from "@/features/portal/custom-modules-server";

const templateCache = new Map<string, { buffer: Buffer; at: number }>();
const TEMPLATE_CACHE_MS = 10 * 60_000;

/** The workbook a module was uploaded with, or the bundled official one. */
export async function loadModuleTemplate(mod: {
  storageBucket?: string;
  storagePath?: string;
  filename?: string;
  sha256?: string;
  updatedAt?: string;
  uploadedAt?: string;
}): Promise<Buffer | null> {
  if (mod.storageBucket && mod.storagePath) {
    const key = `${mod.storageBucket}/${mod.storagePath}#${mod.sha256 || mod.updatedAt || mod.uploadedAt || ""}`;
    const hit = templateCache.get(key);
    if (hit && Date.now() - hit.at < TEMPLATE_CACHE_MS) return hit.buffer;
    const adminClient = getAdminSupabaseClient();
    if (adminClient) {
      try {
        const { data: blob } = await adminClient.storage.from(mod.storageBucket).download(mod.storagePath);
        if (blob) {
          const buffer = Buffer.from(await blob.arrayBuffer());
          if (templateCache.size > 200) templateCache.clear();
          templateCache.set(key, { buffer, at: Date.now() });
          return buffer;
        }
      } catch {
        // Fall back to the bundled template or a clean generated workbook
      }
    }
  }
  if (mod.filename) {
    const officialTemplatePath = path.resolve(process.cwd(), "src", "templates", "excels", mod.filename);
    if (fs.existsSync(officialTemplatePath)) return fs.readFileSync(officialTemplatePath);
  }
  return null;
}
