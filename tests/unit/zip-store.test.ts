import { describe, expect, it } from "vitest";
import { buildZip, crc32 } from "@/lib/zip-store";

/** Reads a STORE-only ZIP via its central directory, the way standard unzip tools do. */
function readZip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    expect(view.getUint16(p + 8, true) & 0x0800).toBe(0x0800);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const extraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + extraLen;
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    out[name] = dec.decode(data);
    p += 46 + nameLen;
  }
  return out;
}

describe("zip-store", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("builds a valid ZIP with folders, UTF-8 names and de-duplicated names", () => {
    const enc = new TextEncoder();
    const files = readZip(
      buildZip([
        { name: "CSE/TLR_file.xlsx", data: enc.encode("cse tlr") },
        { name: "ECE/RP file ✓.xlsx", data: enc.encode("ece rp") },
        { name: "CSE/TLR_file.xlsx", data: enc.encode("second copy") },
        { name: "empty.txt", data: new Uint8Array(0) },
      ])
    );
    expect(files).toEqual({
      "CSE/TLR_file.xlsx": "cse tlr",
      "ECE/RP file ✓.xlsx": "ece rp",
      "CSE/TLR_file (2).xlsx": "second copy",
      "empty.txt": "",
    });
  });
});
