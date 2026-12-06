import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { dataDir } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach a file." }, { status: 400 });
  const safe = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
  const name = `${crypto.randomUUID().slice(0, 8)}-${safe}`;
  const dir = dataDir("uploads");
  fs.writeFileSync(path.join(dir, name), Buffer.from(await file.arrayBuffer()));
  return NextResponse.json({ file_ref: `data/uploads/${name}` });
}
