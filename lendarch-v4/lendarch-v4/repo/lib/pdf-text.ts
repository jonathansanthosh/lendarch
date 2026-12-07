import zlib from "zlib";

function ascii85Decode(input: string): Buffer {
  let source = input.replace(/\s+/g, "");
  if (source.startsWith("<~")) source = source.slice(2);
  if (source.endsWith("~>")) source = source.slice(0, -2);
  const bytes: number[] = [];
  let i = 0;
  while (i < source.length) {
    if (source[i] === "z") {
      bytes.push(0, 0, 0, 0);
      i += 1;
      continue;
    }
    const chunk = source.slice(i, i + 5);
    i += chunk.length;
    let value = 0;
    for (let j = 0; j < 5; j += 1) {
      const code = j < chunk.length ? chunk.charCodeAt(j) : 117;
      value = value * 85 + (code - 33);
    }
    const produced = chunk.length === 5 ? 4 : Math.max(chunk.length - 1, 0);
    const parts = [
      Math.floor(value / 16777216) % 256,
      Math.floor(value / 65536) % 256,
      Math.floor(value / 256) % 256,
      Math.floor(value) % 256,
    ];
    for (let index = 0; index < produced; index += 1) bytes.push(parts[index]);
  }
  return Buffer.from(bytes);
}

function decodeLiteral(raw: string): string {
  return raw
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)))
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function stringsFromContent(content: Buffer): string[] {
  const text = content.toString("latin1");
  const lines: string[] = [];
  const pattern = /\((?:\\[0-7]{1,3}|\\.|[^\\)])*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const inner = match[0].slice(1, -1);
    const decoded = decodeLiteral(inner)
      .replace(/\u0096/g, "–")
      .replace(/\u0097/g, "—");
    if (decoded.trim()) lines.push(decoded);
  }
  return lines;
}

function inflateStream(dict: string, raw: Buffer): Buffer {
  let data = raw;
  if (dict.includes("/ASCII85Decode")) {
    data = ascii85Decode(raw.toString("latin1"));
  }
  if (dict.includes("/FlateDecode")) {
    data = zlib.inflateSync(data);
  }
  return data;
}

/** Pull visible text lines out of a born-digital PDF. Image-only files return no lines. */
export function extractPdfLines(buffer: Buffer): { lines: string[]; pageCount: number } {
  const latin = buffer.toString("latin1");
  const pageCount = latin.match(/\/Type\s*\/Page(?!s)/g)?.length ?? 1;
  const lines: string[] = [];
  const streamPattern = /<<([^>]*?)>>\s*stream\r?\n([\s\S]*?)endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(latin))) {
    const dict = match[1];
    if (!dict.includes("/FlateDecode") && !dict.includes("/ASCII85Decode")) continue;
    try {
      const content = inflateStream(dict, Buffer.from(match[2], "latin1"));
      lines.push(...stringsFromContent(content));
    } catch (error) {
      if (process.env.PDF_DEBUG) console.error("stream decode failed", error);
    }
  }
  return { lines, pageCount };
}

export function linesToText(lines: string[]): string {
  return lines.join("\n");
}
