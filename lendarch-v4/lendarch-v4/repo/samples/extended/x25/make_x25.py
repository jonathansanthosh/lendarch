"""Build the X25 scan: X07's paystub as a 150 dpi image-only PDF with the "Net Pay - Direct Deposit"
label covered, as if by a sticky note. The amount beside it stays visible.

docintel cannot find net pay without its label, so it refuses the page. A vision model can still read
the amount, and every figure it returns is in the OCR words. Used by scripts/test-llm.ts (X25).

    python samples/extended/x25/make_x25.py
"""
import io
import os
import subprocess
import sys

import pytesseract
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SOURCE = os.path.join(ROOT, "samples", "extended", "income_docs", "X07_paystub_2026-11-27.pdf")
OUT = os.path.join(HERE, "X25_paystub_2026-11-27_scanned.pdf")
LABEL = ["Net", "Pay", "-", "Direct", "Deposit"]

png = subprocess.run([sys.executable, "-m", "docintel", "render", SOURCE, "--page", "1", "--dpi", "150"], cwd=ROOT, capture_output=True, check=True).stdout
img = Image.open(io.BytesIO(png)).convert("RGB")
data = pytesseract.image_to_data(img, output_type=pytesseract.Output.DICT)
words = [(data["text"][i].strip(), data["left"][i], data["top"][i], data["width"][i], data["height"][i]) for i in range(len(data["text"])) if data["text"][i].strip()]
box = None
for i in range(len(words) - 1):
    if words[i][0] == "Net" and words[i + 1][0] == "Pay":
        line = [w for w in words[i:i + 6] if w[0] in LABEL]
        x0 = min(w[1] for w in line) - 6
        y0 = min(w[2] for w in line) - 6
        x1 = max(w[1] + w[3] for w in line) + 6
        y1 = max(w[2] + w[4] for w in line) + 6
        box = (x0, y0, x1, y1)
        break
if box is None:
    raise SystemExit("Could not find the Net Pay label")
ImageDraw.Draw(img).rectangle(box, fill=(250, 246, 200))  # a pale yellow note
img.save(OUT, "PDF", resolution=150)
print(f"wrote {OUT}, covered {box}")
