"""Turn a Word file (.docx) into a PDF that docintel reads with its normal text-layer path.

A Word file has no page layout docintel can use: no word positions, no columns. So it is laid out
again, plainly, in a way the statement and form parsers understand:

  * the body is walked in document order (paragraphs and tables as they appear);
  * a paragraph is one line, wrapped to the page width; explicit page breaks are kept;
  * a table row is one line, each cell at a fixed column x position for that table, and a cell that
    parses as money is right-aligned, because the statement parser finds columns from x positions;
  * header and footer text is drawn on every text page (account numbers and statement periods often
    live there);
  * each picture a paragraph actually shows goes on its own page with nothing else on it, so
    load_pages() OCRs it like a scanned page (HEIC and TIFF pictures are converted first);
  * Helvetica 9 pt on letter paper; the original file name is in the PDF metadata.

The PDF is cached as data/converted/<sha256 of the Word file>.pdf and reused, so the Document reader
renders the same pages the reader read and "View on page" lands on the right spot.

Uses python-docx (MIT) and reportlab (BSD). No language model is involved.
"""

from __future__ import annotations

import hashlib
import io
import os

from .formats import HeldFile, converted_dir, heif_ready

FONT = "Helvetica"
SIZE = 9
LEADING = 11.5
MARGIN = 54  # 0.75 inch
HOLD_EMPTY = "This Word file has no text or pictures that could be read."

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_V = "{urn:schemas-microsoft-com:vml}"


def _sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _paragraph_parts(p_el, part) -> list[tuple[str, object]]:
    """A paragraph as ('text', str), ('break', None) and ('image', bytes) pieces, in order."""
    parts: list[tuple[str, object]] = []
    text = ""
    ppr = p_el.find(f"{_W}pPr")
    if ppr is not None and ppr.find(f"{_W}pageBreakBefore") is not None:
        parts.append(("break", None))
    for el in p_el.iter():
        tag = el.tag
        if tag == f"{_W}t":
            text += el.text or ""
        elif tag == f"{_W}tab":
            text += "    "
        elif tag == f"{_W}br":
            if el.get(f"{_W}type") == "page":
                parts.append(("text", text))
                text = ""
                parts.append(("break", None))
            else:
                parts.append(("text", text))
                text = ""
        elif tag in (f"{_A}blip", f"{_V}imagedata"):
            rid = el.get(f"{_R}embed") or el.get(f"{_R}id")
            related = part.related_parts.get(rid) if rid else None
            if related is not None and getattr(related, "blob", None):
                parts.append(("text", text))
                text = ""
                parts.append(("image", related.blob))
    parts.append(("text", text))
    return parts


def _cell_texts(tr_el) -> list[str]:
    """Each cell of a table row, merged cells counted once."""
    cells = []
    for tc in tr_el.findall(f"{_W}tc"):
        cells.append(" ".join("".join(t.text or "" for t in p.iter(f"{_W}t")) for p in tc.iter(f"{_W}p")).strip())
    return cells


def _header_footer_lines(doc) -> tuple[list[str], list[str]]:
    head: list[str] = []
    foot: list[str] = []
    for section in doc.sections:
        for target, block in ((head, section.header), (foot, section.footer)):
            try:
                if block.is_linked_to_previous and target:
                    continue
                for p in block.paragraphs:
                    if p.text.strip() and p.text.strip() not in target:
                        target.append(p.text.strip())
                for table in block.tables:
                    for row in table.rows:
                        line = "    ".join(c.text.strip() for c in row.cells if c.text.strip())
                        if line and line not in target:
                            target.append(line)
            except Exception:  # a damaged header should not stop the body from being read
                continue
    return head, foot


def _image_reader(blob: bytes):
    """A reportlab ImageReader for a picture, converting HEIC and TIFF to PNG first."""
    from PIL import Image, ImageOps
    from reportlab.lib.utils import ImageReader

    heif_ready()
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(blob)))
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return ImageReader(buf), img.size


def docx_to_pdf(path: str) -> str:
    """Convert a .docx to a PDF (cached by content) and return the PDF's path."""
    out = os.path.join(converted_dir(), f"{_sha256(path)}.pdf")
    if os.path.exists(out) and os.path.getsize(out) > 0:
        return out
    try:
        import docx  # python-docx
    except ImportError as exc:  # pragma: no cover - depends on the install
        raise HeldFile("Word files need the python-docx package: pip install python-docx") from exc
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.utils import simpleSplit
    from reportlab.pdfbase.pdfmetrics import stringWidth
    from reportlab.pdfgen import canvas

    from .money import parse_money

    try:
        document = docx.Document(path)
    except Exception as exc:
        raise HeldFile("This Word file could not be opened. Please save it again as .docx or PDF and upload it again.") from exc

    width, height = letter
    usable = width - 2 * MARGIN
    head, foot = _header_footer_lines(document)
    tmp = out + ".part"
    c = canvas.Canvas(tmp, pagesize=letter)
    c.setTitle(os.path.basename(path))
    c.setSubject("Converted from Word to a PDF before reading (LendArch docintel)")
    c.setAuthor(os.path.basename(path))

    state = {"y": 0.0, "page_has_content": False, "text_seen": False, "images": 0}

    def start_page():
        # The header is drawn when the page gets its first line, so a page is never header-only.
        state["y"] = height - MARGIN
        state["page_has_content"] = False

    def ensure_header():
        if state["page_has_content"]:
            return
        state["page_has_content"] = True
        c.setFont(FONT, SIZE)
        for text in head:
            for piece in simpleSplit(text, FONT, SIZE, usable):
                c.drawString(MARGIN, state["y"], piece)
                state["y"] -= LEADING
        if head:
            state["y"] -= LEADING / 2

    def finish_page():
        c.setFont(FONT, SIZE)
        y = MARGIN - LEADING
        for line in reversed(foot):
            for piece in reversed(simpleSplit(line, FONT, SIZE, usable)):
                c.drawString(MARGIN, y + LEADING, piece)
                y += LEADING
        c.showPage()

    def need(lines: int = 1):
        ensure_header()
        if state["y"] - lines * LEADING < MARGIN + LEADING * (len(foot) + 1):
            finish_page()
            start_page()
            ensure_header()

    def line(text: str):
        for piece in simpleSplit(text, FONT, SIZE, usable) or [""]:
            need()
            c.drawString(MARGIN, state["y"], piece)
            state["y"] -= LEADING
        if text.strip():
            state["text_seen"] = True

    def page_break():
        if state["page_has_content"]:
            finish_page()
            start_page()

    def image_page(blob: bytes):
        try:
            reader, (iw, ih) = _image_reader(blob)
        except Exception:
            line("[a picture in the Word file could not be opened]")
            return
        # Close the text page, put the picture alone on a page (no header text, so it is OCR'd), then go on.
        if state["page_has_content"]:
            finish_page()
        scale = min(width / iw, height / ih)
        dw, dh = iw * scale, ih * scale
        c.drawImage(reader, (width - dw) / 2, (height - dh) / 2, dw, dh)
        c.showPage()
        state["images"] += 1
        start_page()

    def table(tbl_el):
        rows = [_cell_texts(tr) for tr in tbl_el.findall(f"{_W}tr")]
        rows = [r for r in rows if any(cell for cell in r)]
        if not rows:
            return
        ncols = max(len(r) for r in rows)
        # Fixed column positions for the whole table, widths in proportion to the longest cell.
        longest = [max((stringWidth(r[i], FONT, SIZE) for r in rows if i < len(r)), default=0) + 8 for i in range(ncols)]
        total = sum(longest) or 1
        widths = [usable * w / total for w in longest] if total > usable else [w + (usable - total) / ncols for w in longest]
        xs = [MARGIN + sum(widths[:i]) for i in range(ncols)]
        for r in rows:
            need()
            for i, cell in enumerate(r):
                if not cell:
                    continue
                text = cell
                while text and stringWidth(text, FONT, SIZE) > widths[i] - 4:
                    text = text[:-1]
                if parse_money(cell.replace(" ", "")) and text == cell:
                    c.drawRightString(xs[i] + widths[i] - 4, state["y"], text)
                else:
                    c.drawString(xs[i], state["y"], text)
            state["y"] -= LEADING
            state["text_seen"] = True
        state["y"] -= LEADING / 2

    start_page()
    body = document.element.body
    for child in body.iterchildren():
        tag = child.tag
        if tag == f"{_W}p":
            for kind, value in _paragraph_parts(child, document.part):
                if kind == "text":
                    if str(value).strip():
                        line(str(value))
                elif kind == "break":
                    page_break()
                elif kind == "image":
                    image_page(value)  # type: ignore[arg-type]
        elif tag == f"{_W}tbl":
            table(child)
    if state["page_has_content"]:
        finish_page()
    if not state["text_seen"] and not state["images"]:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise HeldFile(HOLD_EMPTY)
    c.save()
    os.replace(tmp, out)
    return out
