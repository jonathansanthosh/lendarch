import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { DOCUMENT_TYPES, docintelUnzip } from "@/lib/docintel";
import { dataDir, loadSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED = /\.(pdf|jpe?g|png|tiff?|heic|heif|docx|zip)$/i;

/**
 * POST /api/uploads (multipart, field "file") -> { file_ref, mime_type, files?, held? }
 * Each upload gets its own folder so the original file name is kept: messages to the borrower
 * then name the file they actually sent ("X07_paystub.pdf", not "3f2a9c1e-X07_paystub.pdf").
 *
 * A zip is unpacked in Python (docintel/bundle.py, with the zip slip, size, ratio and nesting limits)
 * into the same folder, next to the original zip, which is kept for the audit trail. The answer lists
 * one file_ref per extracted document, plus what was held and why.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach a file." }, { status: 400 });
  if (/\.doc$/i.test(file.name)) {
    return NextResponse.json({ error: "This is an older Word format (.doc). Please save it as .docx or PDF and upload it again." }, { status: 400 });
  }
  if (!ALLOWED.test(file.name)) {
    return NextResponse.json({ error: "This type of file cannot be read. Send PDF, Word (.docx), JPEG, PNG, TIFF, iPhone photos (HEIC) or a zip of these." }, { status: 400 });
  }
  let limit = 0;
  let zipFiles = 50;
  let zipMb = 200;
  try {
    const settings = loadSettings();
    limit = settings.max_document_bytes ?? 0;
    zipFiles = settings.zip_max_files ?? 50;
    zipMb = settings.zip_max_uncompressed_mb ?? 200;
  } catch {
    limit = 0;
  }
  const isZip = /\.zip$/i.test(file.name);
  // The document size limit applies to each document; a zip is limited by its unpacked total instead.
  if (!isZip && limit && file.size > limit) {
    return NextResponse.json({ error: `This file is ${(file.size / 1_048_576).toFixed(1)} MB; the limit is ${(limit / 1_048_576).toFixed(1)} MB.` }, { status: 400 });
  }
  const safe = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
  const folder = crypto.randomUUID().slice(0, 8);
  const dir = path.join(dataDir("uploads"), folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, safe), Buffer.from(await file.arrayBuffer()));
  const fileRef = `data/uploads/${folder}/${safe}`;
  const ext = (safe.split(".").pop() ?? "").toLowerCase();
  if (!isZip) return NextResponse.json({ file_ref: fileRef, mime_type: DOCUMENT_TYPES[ext] ?? "application/octet-stream" });

  try {
    const unpacked = await docintelUnzip(path.join(dir, safe), dir, zipFiles, zipMb);
    return NextResponse.json({
      file_ref: fileRef,
      mime_type: DOCUMENT_TYPES.zip,
      files: unpacked.extracted.map((x) => ({
        file_ref: `data/uploads/${folder}/${x.name}`,
        name: x.name,
        entry: x.entry,
        mime_type: DOCUMENT_TYPES[(x.name.split(".").pop() ?? "").toLowerCase()] ?? "application/octet-stream",
      })),
      held: unpacked.held.map((x) => ({ name: x.name, reason: x.reason })),
    });
  } catch (error) {
    return NextResponse.json({ error: `The zip could not be opened: ${(error as Error).message.slice(0, 200)}` }, { status: 400 });
  }
}
