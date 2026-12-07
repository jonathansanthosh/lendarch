/**
 * Read page images with the Tesseract build that ships in this project.
 * The engine is tesseract.js (Apache-2.0): the same Tesseract OCR, compiled
 * to WebAssembly, plus the English traineddata from @tesseract.js-data/eng.
 * It runs on Windows, Mac, and Linux after `npm install`. No system installer.
 *
 * Usage: node scripts/ocr-batch.mjs pages.json words.json
 * pages.json is a list of PNG paths. words.json is written as a list of word lists:
 * { text, conf, left, top, width, height } with conf on the 0-100 scale.
 */
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const { createWorker } = require("tesseract.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const langPath = path.join(root, "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int");
const trained = path.join(langPath, "eng.traineddata.gz");

if (!fs.existsSync(trained)) {
  console.error("English OCR data is not in this project. From the project folder run: npm install");
  process.exit(1);
}

const manifest = process.argv[2];
const outPath = process.argv[3];
if (!manifest || !outPath) {
  console.error("Usage: node scripts/ocr-batch.mjs pages.json words.json");
  process.exit(1);
}

const files = JSON.parse(fs.readFileSync(manifest, "utf8"));
const worker = await createWorker("eng", 1, {
  langPath,
  gzip: true,
  cachePath: path.join(root, "tools", "tesscache"),
});

try {
  await worker.setParameters({
    tessedit_pageseg_mode: process.env.DOCINTEL_PSM || "4",
    preserve_interword_spaces: "1",
  });
  const out = [];
  for (const file of files) {
    const { data } = await worker.recognize(file);
    out.push(
      (data.words || []).map((word) => ({
        text: word.text || "",
        conf: word.confidence,
        left: word.bbox.x0,
        top: word.bbox.y0,
        width: word.bbox.x1 - word.bbox.x0,
        height: word.bbox.y1 - word.bbox.y0,
      })),
    );
  }
  fs.writeFileSync(outPath, JSON.stringify(out));
} finally {
  await worker.terminate();
}
