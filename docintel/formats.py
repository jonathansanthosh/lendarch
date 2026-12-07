"""Recognize what a file really is, from its first bytes and, failing that, its name.

Borrowers rename files, phones save HEIC photos as .jpg, and a Word file is a zip. The reading path
is chosen from the content, so a renamed file is still read the right way:

    %PDF                      -> pdf
    ....ftyp + heic/heix/heif/mif1 brand at bytes 8 to 12 -> heic
    JPEG, PNG, TIFF magic     -> image
    PK.. with word/document.xml -> docx   (checked before zip, so a .docx is never unpacked)
    PK..                      -> zip
    D0 CF 11 E0 (OLE)         -> doc      (Word 97 and older, not read)

Plain-language holds for formats that are not read are defined here, so the CLI, the HTTP API and
the desk say the same thing.
"""

from __future__ import annotations

import os
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp", ".webp", ".heic", ".heif"}
SUPPORTED_EXTS = {".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".heic", ".heif", ".docx"}
HEIC_BRANDS = {b"heic", b"heix", b"heif", b"mif1", b"heim", b"heis", b"hevc", b"hevx", b"msf1"}

HOLD_DOC = "This is an older Word format (.doc). Please save it as .docx or PDF and upload it again."
HOLD_HEIC_PACKAGE = "HEIC photos need the pillow-heif package: pip install pillow-heif"
HOLD_ZIP_HERE = "This is a zip file. Its documents are read one by one after it is unpacked."


class HeldFile(Exception):
    """A file that is not read, with the plain reason a lender or borrower sees."""


def converted_dir() -> str:
    """Where converted and split PDFs are cached (data/converted, or DOCINTEL_CONVERTED_DIR)."""
    folder = os.environ.get("DOCINTEL_CONVERTED_DIR") or os.path.join(ROOT, "data", "converted")
    os.makedirs(folder, exist_ok=True)
    return folder


def sniff(path: str) -> str:
    """pdf | heic | image | docx | doc | zip | unknown"""
    try:
        with open(path, "rb") as f:
            head = f.read(16)
    except OSError:
        return "unknown"
    if head.startswith(b"%PDF"):
        return "pdf"
    if head[4:8] == b"ftyp" and head[8:12] in HEIC_BRANDS:
        return "heic"
    if head.startswith(b"\xff\xd8\xff") or head.startswith(b"\x89PNG\r\n\x1a\n") or head[:4] in (b"II*\x00", b"MM\x00*"):
        return "image"
    if head.startswith(b"PK\x03\x04") or head.startswith(b"PK\x05\x06"):
        try:
            with zipfile.ZipFile(path) as z:
                if "word/document.xml" in z.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            return "unknown"
        return "zip"
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "doc"
    ext = os.path.splitext(path)[1].lower()
    if ext == ".pdf":
        return "pdf"
    if ext in (".heic", ".heif"):
        return "heic"
    if ext in IMAGE_EXTS:
        return "image"
    if ext == ".docx":
        return "docx"
    if ext == ".doc":
        return "doc"
    if ext == ".zip":
        return "zip"
    return "unknown"


_HEIF_READY: bool | None = None


def heif_ready() -> bool:
    """Register the HEIF opener with Pillow once. False when pillow-heif is not installed."""
    global _HEIF_READY
    if _HEIF_READY is None:
        try:
            from pillow_heif import register_heif_opener

            register_heif_opener()
            _HEIF_READY = True
        except Exception:  # missing package or a broken wheel: HEIC files are held, others still work
            _HEIF_READY = False
    return _HEIF_READY


def open_image(path: str):
    """Open a photo upright (iPhone photos are often stored sideways with an EXIF rotation)."""
    from PIL import Image, ImageOps

    if sniff(path) == "heic" and not heif_ready():
        raise HeldFile(HOLD_HEIC_PACKAGE)
    return ImageOps.exif_transpose(Image.open(path))


def readable_path(path: str) -> tuple[str, str, list[str]]:
    """The file docintel reads for `path`, its source format, and notes for the run log.

    A Word file is converted to a PDF (cached by content hash) so every parser and self-check applies
    unchanged. Formats that are never read raise HeldFile with the plain reason.
    """
    kind = sniff(path)
    if kind == "docx":
        from .docx_to_pdf import docx_to_pdf

        return docx_to_pdf(path), "docx", ["Converted from Word to a PDF before reading"]
    if kind == "doc":
        raise HeldFile(HOLD_DOC)
    if kind == "zip":
        raise HeldFile(HOLD_ZIP_HERE)
    if kind == "heic":
        if not heif_ready():
            raise HeldFile(HOLD_HEIC_PACKAGE)
        return path, "heic", []
    if kind == "image":
        return path, "image", []
    return path, "pdf", []
