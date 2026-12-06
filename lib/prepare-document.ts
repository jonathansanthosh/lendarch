import fs from "fs";
import { scoreBuffer } from "./image-confidence";
import { extractPdfLines } from "./pdf-text";
import type { RuntimeSettings } from "./types";

export interface PreparedDocument {
  text: string;
  pageCount: number;
  imageBlocked: boolean;
  skipModel: boolean;
  holdItems: string[];
  notes: { step: string; detail: string }[];
}

type Kind = "jpeg" | "png" | "heic" | "tiff" | "pdf" | "docx" | "other";

const RENDER_SCALE = 2;

type MammothImage = { contentType: string; readAsBase64String: () => Promise<string> };
type MammothApi = {
  extractRawText: (input: { buffer: Buffer }) => Promise<{ value: string }>;
  convertToHtml: (input: { buffer: Buffer }, options: { convertImage: unknown }) => Promise<{ value: string }>;
  images: { imgElement: (fn: (image: MammothImage) => Promise<{ src: string }>) => unknown };
};

export async function prepareDocument(filePath: string, mime: string | undefined, settings: RuntimeSettings): Promise<PreparedDocument> {
  const kind = fileKind(filePath, mime ?? "");
  const buffer = fs.readFileSync(filePath);
  if (kind === "jpeg" || kind === "png") return scorePhoto(buffer, settings, "Photo");
  if (kind === "heic" || kind === "tiff") return scoreConvertedPhoto(buffer, kind, settings);
  if (kind === "pdf") return preparePdf(buffer, settings);
  if (kind === "docx") return prepareDocx(buffer, settings);
  return held(
    "This file type is not read. Send a PDF, a Word document (.docx), or a JPEG, PNG, HEIC, or TIFF.",
    "The file is not a PDF, Word document, or a supported photo, so the model was not asked to read it.",
  );
}

function fileKind(filePath: string, mime: string): Kind {
  const lower = filePath.toLowerCase();
  const type = mime.toLowerCase();
  if (lower.endsWith(".docx") || type.includes("wordprocessingml")) return "docx";
  if (lower.endsWith(".heic") || lower.endsWith(".heif") || type === "image/heic" || type === "image/heif") return "heic";
  if (lower.endsWith(".tif") || lower.endsWith(".tiff") || type === "image/tiff") return "tiff";
  if (lower.endsWith(".png") || type === "image/png") return "png";
  if (/\.jpe?g$/.test(lower) || type === "image/jpeg" || type === "image/jpg") return "jpeg";
  if (lower.endsWith(".pdf") || type === "application/pdf") return "pdf";
  return "other";
}

async function scorePhoto(buffer: Buffer, settings: RuntimeSettings, label: string): Promise<PreparedDocument> {
  const score = await scoreBuffer(buffer, settings);
  return {
    text: score.text || "No readable text was recovered from this image.",
    pageCount: 1,
    imageBlocked: score.confidence < settings.ocr_critical_field_confidence_floor,
    skipModel: false,
    holdItems: [],
    notes: [scoreNote(label, score, settings.ocr_critical_field_confidence_floor)],
  };
}

async function scoreConvertedPhoto(buffer: Buffer, kind: "heic" | "tiff", settings: RuntimeSettings): Promise<PreparedDocument> {
  try {
    const jpeg = await toJpeg(buffer, kind);
    const prepared = await scorePhoto(jpeg, settings, kind === "heic" ? "HEIC photo" : "TIFF photo");
    prepared.notes.unshift({ step: "Document intake", detail: `Converted the ${kind.toUpperCase()} to JPEG before the photo gate.` });
    return prepared;
  } catch {
    return held(
      `This ${kind.toUpperCase()} could not be converted to a JPEG, so it was not read.`,
      `The ${kind.toUpperCase()} could not be converted, so the model was not asked to read it.`,
    );
  }
}

async function preparePdf(buffer: Buffer, settings: RuntimeSettings): Promise<PreparedDocument> {
  const extracted = extractPdfLines(buffer);
  const text = extracted.lines.join("\n");
  if (text.trim()) {
    if (extracted.pageCount > settings.max_document_pages) return tooManyPages(extracted.pageCount, settings.max_document_pages);
    return {
      text,
      pageCount: extracted.pageCount,
      imageBlocked: false,
      skipModel: false,
      holdItems: [],
      notes: [{ step: "Document intake", detail: `PDF text layer, ${extracted.pageCount} page(s). The embedded words were used and the pages were not photographed.` }],
    };
  }
  return rasterizePdf(buffer, settings);
}

async function rasterizePdf(buffer: Buffer, settings: RuntimeSettings): Promise<PreparedDocument> {
  const mupdf = await import("mupdf");
  let doc: { destroy: () => void } | null = null;
  try {
    const opened = mupdf.Document.openDocument(buffer, "application/pdf");
    doc = opened;
    if (opened.needsPassword()) {
      return held("This PDF is password protected, so it was not read.", "The PDF asks for a password, so the model was not asked to read it.");
    }
    const pageCount = opened.countPages();
    if (pageCount > settings.max_document_pages) return tooManyPages(pageCount, settings.max_document_pages);
    const notes: PreparedDocument["notes"] = [{
      step: "Document intake",
      detail: `No PDF text layer. Rendering ${pageCount} page(s) for the photo gate.`,
    }];
    const parts: string[] = [];
    let blocked = false;
    for (let index = 0; index < pageCount; index += 1) {
      const page = opened.loadPage(index);
      const pixmap = page.toPixmap(mupdf.Matrix.scale(RENDER_SCALE, RENDER_SCALE), mupdf.ColorSpace.DeviceRGB, false);
      const jpeg = Buffer.from(pixmap.asJPEG(92));
      pixmap.destroy();
      const score = await scoreBuffer(jpeg, settings);
      notes.push(scoreNote(`Rendered page ${index + 1}`, score, settings.ocr_critical_field_confidence_floor));
      if (score.confidence < settings.ocr_critical_field_confidence_floor) blocked = true;
      if (score.text) parts.push(score.text);
    }
    return {
      text: parts.join("\n\n") || "No readable text was recovered from this scanned PDF.",
      pageCount,
      imageBlocked: blocked,
      skipModel: false,
      holdItems: [],
      notes,
    };
  } catch {
    return held("This PDF could not be rendered, so it was not read.", "The PDF could not be rendered, so the model was not asked to read it.");
  } finally {
    doc?.destroy();
  }
}

async function prepareDocx(buffer: Buffer, settings: RuntimeSettings): Promise<PreparedDocument> {
  try {
    const mammoth = (await import("mammoth")).default as MammothApi;
    const text = (await mammoth.extractRawText({ buffer })).value.trim();
    const images: Buffer[] = [];
    await mammoth.convertToHtml({ buffer }, {
      convertImage: mammoth.images.imgElement(async (image) => {
        images.push(Buffer.from(await image.readAsBase64String(), "base64"));
        return { src: "" };
      }),
    });
    const notes: PreparedDocument["notes"] = [{
      step: "Document intake",
      detail: `Word document. The document text was read directly${images.length ? `, plus ${images.length} embedded image(s)` : ""}.`,
    }];
    const parts = text ? [text] : [];
    let blocked = false;
    let passedImage = false;
    for (let index = 0; index < images.length; index += 1) {
      const photo = await asPhoto(images[index]);
      if (!photo) {
        notes.push({ step: "Document intake", detail: `Embedded image ${index + 1} is not a JPEG, PNG, HEIC, or TIFF, so it was left out.` });
        continue;
      }
      const score = await scoreBuffer(photo, settings);
      notes.push(scoreNote(`Embedded image ${index + 1}`, score, settings.ocr_critical_field_confidence_floor));
      if (score.confidence < settings.ocr_critical_field_confidence_floor) {
        if (!text) blocked = true;
        continue;
      }
      passedImage = true;
      if (score.text) parts.push(score.text);
    }
    if (!text && images.length > 0 && !passedImage) blocked = true;
    return {
      text: parts.join("\n\n") || "No readable text was recovered from this Word document.",
      pageCount: 1,
      imageBlocked: blocked,
      skipModel: false,
      holdItems: [],
      notes,
    };
  } catch {
    return held("This Word document could not be read.", "The Word document could not be opened, so the model was not asked to read it.");
  }
}

async function asPhoto(buffer: Buffer): Promise<Buffer | null> {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return buffer;
  if (buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return buffer;
  const brand = buffer.subarray(8, 12).toString("ascii");
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp" && /heic|heif|heix|mif1/.test(brand)) {
    try {
      return await toJpeg(buffer, "heic");
    } catch {
      return null;
    }
  }
  if (isTiff(buffer)) {
    try {
      return await toJpeg(buffer, "tiff");
    } catch {
      return null;
    }
  }
  return null;
}

function isTiff(buffer: Buffer): boolean {
  const mark = buffer.subarray(0, 4).toString("hex");
  return mark === "49492a00" || mark === "4d4d002a";
}

async function toJpeg(buffer: Buffer, kind: "heic" | "tiff"): Promise<Buffer> {
  if (kind === "heic") {
    const loaded = await import("heic-convert");
    const convert = (loaded.default ?? loaded) as (options: { buffer: Buffer; format: "JPEG"; quality: number }) => Promise<ArrayBuffer>;
    return Buffer.from(await convert({ buffer, format: "JPEG", quality: 0.92 }));
  }
  const sharp = (await import("sharp")).default;
  return sharp(buffer).jpeg({ quality: 92 }).toBuffer();
}

function scoreNote(label: string, score: { confidence: number; method: string; detail: string }, floor: number): { step: string; detail: string } {
  return {
    step: "Image confidence",
    detail: `${label} scored ${score.confidence.toFixed(3)} by ${score.method}. ${score.detail} Floor is ${floor}.`,
  };
}

function tooManyPages(pageCount: number, limit: number): PreparedDocument {
  return held(
    `The file is ${pageCount} pages, over the ${limit} page limit.`,
    `The file is over the page limit, so the model was not asked to read it.`,
  );
}

function held(item: string, detail: string): PreparedDocument {
  return {
    text: "",
    pageCount: 1,
    imageBlocked: false,
    skipModel: true,
    holdItems: [item],
    notes: [{ step: "Document intake", detail }],
  };
}
