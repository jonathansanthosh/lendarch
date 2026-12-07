"""Turn a file into pages of positioned words.

Two very different inputs end up in the same shape:

1. Born-digital PDF (downloaded from online banking). The PDF already stores
   every character and its position. We read them with pdfplumber. Confidence
   is 1.0 because nothing is guessed.
2. Scanned PDF or phone photo. There is only a picture. We clean the picture
   with OpenCV, then Tesseract OCR reads it and returns each word, its box and
   a 0-100 confidence. A Tesseract already on PATH is used. Otherwise the
   Tesseract build installed by npm in this project reads the page.

Everything downstream works on `Word` objects and never needs to know which
path produced them. Coordinates are always PDF points (1/72 inch), so a rule
like "words within 3 points vertically are on one line" means the same thing
for both paths.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field

import numpy as np

from .formats import IMAGE_EXTS, heif_ready, open_image, readable_path, sniff

# Register the HEIF opener with Pillow once, so iPhone photos (.heic, .heif) open like JPEGs.
# heif_ready() wraps the import in a try block: without pillow-heif, only HEIC files are held.
heif_ready()

OCR_DPI = int(os.environ.get("DOCINTEL_OCR_DPI", "300"))  # Tesseract is most accurate around 300 dpi.
MIN_TEXT_WORDS = 15  # fewer text-layer words than this means "treat as scanned"


@dataclass
class Word:
    text: str
    x0: float
    x1: float
    top: float
    bottom: float
    page: int  # 1-based
    conf: float = 1.0  # 0..1
    size: float = 0.0

    @property
    def cy(self) -> float:
        return (self.top + self.bottom) / 2

    @property
    def h(self) -> float:
        return self.bottom - self.top

    def box(self) -> list[float]:
        return [round(self.x0, 1), round(self.top, 1), round(self.x1, 1), round(self.bottom, 1)]


@dataclass
class Page:
    number: int
    width: float
    height: float
    words: list[Word]
    source: str  # "text_layer" | "ocr"
    dpi: int | None = None
    skew_degrees: float = 0.0
    image_px: tuple[int, int] | None = None
    notes: list[str] = field(default_factory=list)


def _upright(char: dict) -> bool:
    """Watermarks like 'SPECIMEN' are drawn diagonally. Real text is upright.

    pdfplumber gives each character a transform matrix (a, b, c, d, e, f).
    b and c are zero only when the glyph is not rotated, so we keep those.
    """
    a, b, c, d, _, _ = char.get("matrix", (1, 0, 0, 1, 0, 0))
    return bool(char.get("upright", True)) and abs(b) < 1e-3 and abs(c) < 1e-3


def _text_layer_pages(path: str) -> list[Page]:
    import pdfplumber

    pages: list[Page] = []
    with pdfplumber.open(path) as pdf:
        for i, pg in enumerate(pdf.pages, start=1):
            clean = pg.filter(lambda o: o.get("object_type") != "char" or _upright(o))
            raw = clean.extract_words(x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False, extra_attrs=["size"])
            words = [
                Word(w["text"], w["x0"], w["x1"], w["top"], w["bottom"], i, 1.0, float(w.get("size", 0)))
                for w in raw
                if w["text"].strip()
            ]
            pages.append(Page(i, float(pg.width), float(pg.height), words, "text_layer"))
    return pages


# ---------------------------------------------------------------- OCR path


def _estimate_skew(gray: np.ndarray) -> float:
    """Find the rotation that makes text lines most horizontal.

    Idea (projection profile): when lines are level, summing dark pixels per
    row gives sharp peaks (text rows) and valleys (gaps). We try angles from
    -3 to +3 degrees and keep the one with the most "peaky" row sums.
    """
    import cv2

    small = cv2.resize(gray, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    ink = (small < 160).astype(np.float32)
    h, w = ink.shape
    center = (w / 2, h / 2)
    best, best_score = 0.0, -1.0
    for angle in np.arange(-3.0, 3.01, 0.1):
        m = cv2.getRotationMatrix2D(center, angle, 1.0)
        rot = cv2.warpAffine(ink, m, (w, h), flags=cv2.INTER_NEAREST, borderValue=0)
        rows = rot.sum(axis=1)
        score = float(np.var(rows))
        if score > best_score:
            best, best_score = float(angle), score
    return round(best, 2)


def _clean_for_ocr(gray: np.ndarray) -> tuple[np.ndarray, float]:
    """Deskew, then lighten background marks without destroying thin strokes.

    Lesson from the benchmark: a hard black/white threshold breaks blurred
    digits apart (3 -> "3." and "8" -> "C8") and made OCR far worse. Tesseract
    does its own binarisation and does better on clean grayscale. So we only
    straighten the page and push near-white pixels (watermark, paper texture)
    to pure white. Mode is set by DOCINTEL_OCR_CLEAN for experiments.
    """
    import cv2

    mode = os.environ.get("DOCINTEL_OCR_CLEAN", "none")
    angle = _estimate_skew(gray)
    if abs(angle) >= 0.1:
        h, w = gray.shape
        m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        gray = cv2.warpAffine(gray, m, (w, h), flags=cv2.INTER_CUBIC, borderValue=255)
    if mode == "none":
        return gray, angle
    if mode == "hard":
        gray = cv2.medianBlur(gray, 3)
        otsu, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        return np.where(gray > min(otsu, 150), 255, 0).astype(np.uint8), angle
    soft = gray.copy()
    soft[soft > 200] = 255
    return soft, angle


RETRY_DPI = 400  # the second reading of a scan that failed its self-checks


def _enhance(gray: np.ndarray) -> np.ndarray:
    """For the one retry of a failed scan: stretch contrast, then a light denoise. Never binarize.

    Contrast is normalized with CLAHE (local histogram equalization, clip 2.0) so faint print gets
    darker without merging strokes; fastNlMeansDenoising with a small strength (h=5) removes speckle.
    """
    import cv2

    stretched = cv2.normalize(gray, None, 0, 255, cv2.NORM_MINMAX)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return cv2.fastNlMeansDenoising(clahe.apply(stretched), None, h=5, templateWindowSize=7, searchWindowSize=21)


def _prepare_for_ocr(img, enhance: bool) -> tuple[np.ndarray, float]:
    gray = np.array(img.convert("L"))
    clean, angle = _clean_for_ocr(gray)
    if enhance:
        clean = _enhance(clean)
    return clean, angle


def _system_tesseract() -> str | None:
    """The Tesseract program, when this computer already has it on PATH."""
    import shutil

    return shutil.which("tesseract")


def _rows_from_pytesseract(clean: np.ndarray) -> list[dict]:
    import pytesseract

    data = pytesseract.image_to_data(
        clean, config=f"--psm {os.environ.get('DOCINTEL_PSM', '4')} -c preserve_interword_spaces=1", output_type=pytesseract.Output.DICT
    )
    rows = []
    for i, text in enumerate(data["text"]):
        rows.append(
            {
                "text": text or "",
                "conf": float(data["conf"][i]),
                "left": int(data["left"][i]),
                "top": int(data["top"][i]),
                "width": int(data["width"][i]),
                "height": int(data["height"][i]),
            }
        )
    return rows


def _rows_from_project(cleans: list[np.ndarray]) -> list[list[dict]]:
    """Read every page with the Tesseract build that npm installs into this project.

    One Node process handles the whole file, so the WebAssembly engine loads once.
    The language file is @tesseract.js-data/eng, which is the same traineddata the
    engine would otherwise download. It works on Windows, Mac, and Linux.
    """
    import json
    import shutil
    import subprocess
    import tempfile

    from PIL import Image

    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    script = os.path.join(root, "scripts", "ocr-batch.mjs")
    node = shutil.which("node")
    if not node or not os.path.isfile(script):
        raise RuntimeError("Scans are read by the Tesseract build in this project. Node has to be on PATH, and `npm install` has to have been run in the project folder.")
    tmp = tempfile.mkdtemp(prefix="lendarch-ocr-")
    try:
        paths = []
        for i, clean in enumerate(cleans):
            dest = os.path.join(tmp, f"{i}.png")
            Image.fromarray(clean).save(dest)
            paths.append(dest)
        manifest = os.path.join(tmp, "pages.json")
        out_path = os.path.join(tmp, "words.json")
        with open(manifest, "w", encoding="utf-8") as handle:
            json.dump(paths, handle)
        proc = subprocess.run(
            [node, script, manifest, out_path],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=900,
        )
        if proc.returncode != 0 or not os.path.isfile(out_path):
            detail = (proc.stderr or proc.stdout or "the bundled reader returned no message").strip()
            raise RuntimeError(detail[-800:])
        with open(out_path, encoding="utf-8") as handle:
            return json.load(handle)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _recognize(cleans: list[np.ndarray]) -> list[list[dict]]:
    if _system_tesseract():
        return [_rows_from_pytesseract(clean) for clean in cleans]
    return _rows_from_project(cleans)


def _words_from_rows(rows: list[dict], page_no: int, scale_to_points: float) -> list[Word]:
    words: list[Word] = []
    for row in rows:
        text = (row.get("text") or "").strip()
        conf = float(row.get("conf", -1))
        if not text or conf < 0:
            continue
        x, y, w, h = float(row["left"]), float(row["top"]), float(row["width"]), float(row["height"])
        s = scale_to_points
        words.append(Word(text, x * s, (x + w) * s, y * s, (y + h) * s, page_no, conf / 100.0, h * s))
    return words


def _ocr_pdf_pages(path: str, dpi: int = OCR_DPI, enhance: bool = False) -> list[Page]:
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(path)
    prepared: list[np.ndarray] = []
    meta: list[tuple] = []
    for i in range(len(pdf)):
        pg = pdf[i]
        width, height = pg.get_size()
        scale = dpi / 72
        img = pg.render(scale=scale).to_pil()
        clean, angle = _prepare_for_ocr(img, enhance)
        prepared.append(clean)
        meta.append((i + 1, width, height, 1 / scale, angle, img.size))
    recognized = _recognize(prepared)
    pages: list[Page] = []
    for rows, (page_no, width, height, scale_to_points, angle, pixel_size) in zip(recognized, meta):
        pages.append(Page(page_no, width, height, _words_from_rows(rows, page_no, scale_to_points), "ocr", dpi, angle, pixel_size))
    return pages


def _image_pages(path: str, enhance: bool = False) -> list[Page]:
    img = open_image(path)  # EXIF rotation kept: phone photos are often stored sideways
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    w, h = img.size
    # A phone photo has no physical size. Assume the photo spans a letter page.
    points_per_px = 612 / w
    up = 1.0
    target = 2000 * RETRY_DPI // OCR_DPI if enhance else 2000  # the retry reads at 400 dpi instead of 300
    if w < target:  # upscale small photos so Tesseract sees bigger glyphs
        up = target / w
        img = img.resize((int(w * up), int(h * up)))
    clean, angle = _prepare_for_ocr(img, enhance)
    rows = _recognize([clean])[0]
    words = _words_from_rows(rows, 1, points_per_px / up)
    page = Page(1, 612, h * points_per_px, words, "ocr", None, angle, (w, h))
    return [page]


def load_pages(path: str, retry: bool = False) -> list[Page]:
    """Read any supported file into positioned words, choosing the right path per page.

    The path is chosen from the file's content, not only its name: a HEIC photo renamed .jpg is
    still a photo, and a Word file is converted to a PDF first (formats.readable_path).

    retry=True is the one second reading of a scan that failed its self-checks: scanned pages are
    rendered at 400 dpi with contrast normalization and a light denoise (see _enhance). Text-layer
    pages are the same either way.
    """
    path, kind, _ = readable_path(path)
    if kind in ("image", "heic") or (sniff(path) == "unknown" and os.path.splitext(path)[1].lower() in IMAGE_EXTS):
        return _image_pages(path, enhance=retry)
    pages = _text_layer_pages(path)
    if any(len(p.words) < MIN_TEXT_WORDS for p in pages):
        ocr = _ocr_pdf_pages(path, RETRY_DPI, True) if retry else _ocr_pdf_pages(path)
        merged = []
        for tp, op in zip(pages, ocr):
            merged.append(tp if len(tp.words) >= MIN_TEXT_WORDS else op)
        return merged
    return pages


_GLUED = __import__("re").compile(r"^(.*?\d\.\d{2}-?)([A-Za-z].+)$")


_SPLIT_HEAD = __import__("re").compile(r"^[+\-]?\$?\d{1,3}[,.]$")
_SPLIT_TAIL = __import__("re").compile(r"^\d{2,3}([.,]\d{2})?-?$")


def merge_split_numbers(words: list[Word]) -> list[Word]:
    """OCR sometimes breaks one amount into two words: '7,246.' + '36' or '6,' + '946.68'.

    Join them when they sit side by side on the same line and the join is a
    well-formed amount. Only applied to OCR words.
    """
    from .money import parse_money

    out: list[Word] = []
    i = 0
    ws = sorted(words, key=lambda w: (round(w.cy / 4), w.x0))
    while i < len(ws):
        w = ws[i]
        if i + 1 < len(ws):
            n = ws[i + 1]
            same_line = abs(n.cy - w.cy) < max(w.h, n.h) * 0.6 and 0 <= n.x0 - w.x1 < w.h * 1.2
            if same_line and _SPLIT_HEAD.match(w.text) and _SPLIT_TAIL.match(n.text):
                joined = w.text + n.text
                if parse_money(joined):
                    out.append(Word(joined, w.x0, n.x1, min(w.top, n.top), max(w.bottom, n.bottom), w.page,
                                    min(w.conf, n.conf), w.size))
                    i += 2
                    continue
        out.append(w)
        i += 1
    return out


def split_glued(words: list[Word]) -> list[Word]:
    """'-$1,100.00Ending' -> '-$1,100.00' + 'Ending'.

    Some PDF writers place a number and the next label with no space between
    them. The x-split is proportional to the character count.
    """
    out: list[Word] = []
    for w in words:
        m = _GLUED.match(w.text)
        if not m:
            out.append(w)
            continue
        cut = w.x0 + (w.x1 - w.x0) * len(m[1]) / len(w.text)
        out.append(Word(m[1], w.x0, cut, w.top, w.bottom, w.page, w.conf, w.size))
        out.append(Word(m[2], cut, w.x1, w.top, w.bottom, w.page, w.conf, w.size))
    return out
