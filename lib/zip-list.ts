import fs from "fs";
import { resolveInsideRoot } from "./paths";

export interface ZipEntry {
  name: string;
  size: number;
}

/** Names stored in a zip, read from the central directory. Nothing is extracted. */
export function listZipEntries(fileRef: string): ZipEntry[] {
  const buffer = fs.readFileSync(resolveInsideRoot(fileRef));
  const min = Math.max(0, buffer.length - 22 - 65535);
  let eocd = -1;
  for (let index = buffer.length - 22; index >= min; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) return [];
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count && offset + 46 <= buffer.length; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    offset += 46 + nameLength + extraLength + commentLength;
    if (!name || name.endsWith("/")) continue;
    entries.push({ name, size });
  }
  return entries;
}
