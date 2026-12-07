"""Unpack a zip of borrower documents safely, with Python's built-in zipfile.

    python -m docintel unzip documents.zip OUTDIR [--max-files 50] [--max-mb 200]

Prints JSON: {"extracted": [...], "held": [...], "skipped": [...]}. Each extracted file is then read
like any upload (Word and HEIC conversion and combined-PDF splitting included); its type comes from its
content, never from the label someone picked for the zip.

Safety limits:
  * zip slip: no entry may leave OUTDIR. "..", absolute paths and drive letters are refused, and
    folders are flattened into safe file names ("2026/Sept statement.pdf" -> "2026_Sept_statement.pdf");
  * size: at most --max-files documents and --max-mb megabytes uncompressed in total;
  * zip bombs: an entry that expands to more than 100 times its compressed size is refused, and no
    entry may write more bytes than its header declares;
  * a zip inside the zip is not opened;
  * a password-protected zip is not opened;
  * junk (__MACOSX/, .DS_Store, Thumbs.db, desktop.ini, hidden files) is skipped silently;
  * files of other types are held by name ("budget.xlsx is not a supported document type.").
"""

from __future__ import annotations

import os
import re
import zipfile

from .formats import SUPPORTED_EXTS

MAX_RATIO = 100
JUNK_NAMES = {".ds_store", "thumbs.db", "desktop.ini"}

NESTED = "A zip inside the zip was not opened. Please upload the files directly."
PASSWORD = "This zip is password protected. Please send the files without a password."


def _unsafe(name: str) -> bool:
    n = name.replace("\\", "/")
    return n.startswith("/") or bool(re.match(r"^[A-Za-z]:", n)) or any(part == ".." for part in n.split("/"))


def _junk(name: str) -> bool:
    parts = [p for p in name.replace("\\", "/").split("/") if p]
    if not parts:
        return True
    if any(p.lower() == "__macosx" for p in parts):
        return True
    base = parts[-1]
    return base.lower() in JUNK_NAMES or any(p.startswith(".") for p in parts)


def _flat(name: str) -> str:
    parts = [p for p in name.replace("\\", "/").split("/") if p and p not in (".",)]
    joined = "_".join(parts)
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", joined).strip("._") or "file"
    stem, ext = os.path.splitext(safe)
    return stem[:120] + ext.lower()


def unzip(zip_path: str, outdir: str, max_files: int = 50, max_bytes: int = 200 * 1024 * 1024) -> dict:
    zip_name = os.path.basename(zip_path)
    result: dict = {"zip": zip_name, "extracted": [], "held": [], "skipped": []}
    os.makedirs(outdir, exist_ok=True)
    root = os.path.realpath(outdir)
    try:
        z = zipfile.ZipFile(zip_path)
    except zipfile.BadZipFile:
        result["held"].append({"name": zip_name, "reason": f"{zip_name} is not a zip file that can be opened."})
        return result
    with z:
        infos = [i for i in z.infolist() if not i.is_dir()]
        if any(i.flag_bits & 0x1 for i in infos):
            result["held"].append({"name": zip_name, "reason": PASSWORD})
            return result
        used: set[str] = set()
        total = 0
        for info in infos:
            name = info.filename
            base = os.path.basename(name.replace("\\", "/"))
            if _unsafe(name):
                result["held"].append({"name": base or name, "entry": name,
                                       "reason": f"{base or name} was not opened because its folder path points outside the zip."})
                continue
            if _junk(name):
                result["skipped"].append({"name": name, "reason": "system file"})
                continue
            ext = os.path.splitext(base)[1].lower()
            if ext == ".zip":
                result["held"].append({"name": base, "entry": name, "reason": NESTED})
                continue
            if ext not in SUPPORTED_EXTS:
                result["held"].append({"name": base, "entry": name, "reason": f"{base} is not a supported document type."})
                continue
            if info.compress_size and info.file_size / info.compress_size > MAX_RATIO:
                result["held"].append({"name": base, "entry": name,
                                       "reason": f"{base} was not opened because it expands to more than {MAX_RATIO} times its size."})
                continue
            if len(result["extracted"]) >= max_files:
                result["held"].append({"name": base, "entry": name,
                                       "reason": f"{base} was not opened: a zip can hold at most {max_files} documents."})
                continue
            if total + info.file_size > max_bytes:
                result["held"].append({"name": base, "entry": name,
                                       "reason": f"{base} was not opened: the files in a zip can total at most {max_bytes // (1024 * 1024)} MB."})
                continue
            flat = _flat(name)
            stem, fext = os.path.splitext(flat)
            n = 2
            while flat.lower() in used or flat.lower() == zip_name.lower():
                flat = f"{stem}_{n}{fext}"
                n += 1
            target = os.path.realpath(os.path.join(root, flat))
            if os.path.dirname(target) != root:  # belt and braces: never write outside OUTDIR
                result["held"].append({"name": base, "entry": name, "reason": f"{base} was not opened because its name is not safe."})
                continue
            written = 0
            too_big = False
            with z.open(info) as src, open(target, "wb") as dst:
                while True:
                    chunk = src.read(1 << 20)
                    if not chunk:
                        break
                    written += len(chunk)
                    if written > info.file_size or total + written > max_bytes:
                        too_big = True
                        break
                    dst.write(chunk)
            if too_big:
                os.remove(target)
                result["held"].append({"name": base, "entry": name, "reason": f"{base} was not opened because it is larger than the zip says."})
                continue
            used.add(flat.lower())
            total += written
            result["extracted"].append({"name": flat, "entry": name, "path": target, "bytes": written})
    result["total_bytes"] = total
    return result
