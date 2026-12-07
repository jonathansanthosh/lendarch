import fs from "fs";
import { docintelToJpeg, isHeicBytes } from "./docintel";
import type { RuntimeSettings } from "./types";

const isTiffBytes = (b: Buffer) => b.length >= 4 && (b.subarray(0, 4).toString("hex") === "49492a00" || b.subarray(0, 4).toString("hex") === "4d4d002a");

export interface ImageScore {
  confidence: number;
  width: number;
  height: number;
  bytesPerPixel: number;
  method: string;
  detail: string;
  text: string;
}

function jpegSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    const length = buffer.readUInt16BE(offset + 2);
    offset += 2 + length;
  }
  return null;
}

function pngSize(buffer: Buffer): { width: number; height: number } | null {
  const sig = "89504e470d0a1a0a";
  if (buffer.subarray(0, 8).toString("hex") !== sig) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

type OcrWorker = {
  recognize: (image: Buffer) => Promise<{ data: { confidence: number; text?: string } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<OcrWorker | null> | null = null;

export async function shutdownOcr() {
  const worker = await workerPromise;
  workerPromise = null;
  if (worker) await worker.terminate();
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      try {
        const { createWorker } = await import("tesseract.js");
        return await createWorker("eng");
      } catch {
        return null;
      }
    })();
  }
  return workerPromise;
}

/**
 * Confidence for a photographed page.
 * Size and file detail set a ceiling, because a tiny JPEG cannot support a balance
 * even when a recognizer guesses the digits. Tesseract, when it loads, can only pull
 * that score down.
 */
export async function scoreImage(filePath: string, settings: RuntimeSettings): Promise<ImageScore> {
  let buffer: Buffer = fs.readFileSync(filePath);
  let converted = "";
  // HEIC (iPhone) and TIFF photos are measured as the upright JPEG docintel makes from them, so a blurry
  // HEIC photo is held exactly like a blurry JPEG.
  if (!jpegSize(buffer) && !pngSize(buffer) && (isHeicBytes(buffer) || /\.(heic|heif|tiff?)$/i.test(filePath) || isTiffBytes(buffer))) {
    try {
      buffer = await docintelToJpeg(filePath);
      converted = " Measured as a JPEG converted from the original photo.";
    } catch {
      converted = "";
    }
  }
  const size = jpegSize(buffer) ?? pngSize(buffer);
  if (!size) {
    return {
      confidence: 0,
      width: 0,
      height: 0,
      bytesPerPixel: 0,
      method: "unreadable-image",
      detail: "The file is not a photo that can be measured (JPEG, PNG, TIFF or HEIC).",
      text: "",
    };
  }
  const shortSide = Math.min(size.width, size.height);
  const pixels = Math.max(size.width * size.height, 1);
  const bytesPerPixel = buffer.length / pixels;
  const sizeScore = Math.min(1, shortSide / settings.minimum_image_short_side_px);
  const detailScore = Math.min(1, bytesPerPixel / settings.ocr_min_bytes_per_pixel);
  let confidence = Math.min(sizeScore, detailScore);
  let method = "image-geometry";
  let ocrNote = "Tesseract was not applied.";
  let text = "";

  try {
    const worker = await getWorker();
    if (worker) {
      const result = await worker.recognize(buffer);
      text = result.data.text?.trim() ?? "";
      const ocr = Math.max(0, Math.min(1, result.data.confidence / 100));
      if (ocr > 0.01) confidence = Math.min(confidence, ocr);
      method = "tesseract-and-image-geometry";
      ocrNote = `Tesseract mean confidence ${(ocr * 100).toFixed(1)}%.`;
    }
  } catch {
    ocrNote = "Tesseract could not read this file. The geometry score was used.";
  }

  return {
    confidence: Math.round(confidence * 1000) / 1000,
    width: size.width,
    height: size.height,
    bytesPerPixel: Math.round(bytesPerPixel * 1000) / 1000,
    method,
    detail: `${size.width}×${size.height} px, ${bytesPerPixel.toFixed(3)} bytes/pixel. Size score ${sizeScore.toFixed(2)}, detail score ${detailScore.toFixed(2)}. ${ocrNote}${converted}`,
    text,
  };
}
