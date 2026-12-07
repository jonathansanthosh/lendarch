"""Command line.

    python -m docintel extract FILE [--pretty]     read one file, print JSON
    python -m docintel serve [--port 8765]         run the HTTP API (FastAPI)
    python -m docintel train DIR [DIR ...]         train the transaction classifier
    python -m docintel words FILE [--page N]       the words on each page as plain lines (OCR for scans),
                                                   even when the document fails its self-checks
    python -m docintel render FILE [--page N]      one page as PNG (PDF, photo, HEIC, or Word via its PDF)
    python -m docintel to-jpeg FILE                a photo (HEIC, TIFF, ...) as an upright JPEG, quality 92
    python -m docintel split FILE                  only the page groups of a combined PDF, for debugging
    python -m docintel unzip ZIP OUTDIR            unpack a zip safely; prints what was extracted and held
"""

from __future__ import annotations

import argparse
import json
import sys


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="docintel")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ex = sub.add_parser("extract")
    ex.add_argument("files", nargs="+")
    ex.add_argument("--pretty", action="store_true")
    ex.add_argument("--pages", default="", help="only these pages, as one document: FIRST-LAST")
    sv = sub.add_parser("serve")
    sv.add_argument("--host", default="127.0.0.1")
    sv.add_argument("--port", type=int, default=8765)
    rd = sub.add_parser("render", help="write one page as PNG to stdout (for the desk's page viewer)")
    rd.add_argument("file")
    rd.add_argument("--page", type=int, default=1)
    rd.add_argument("--dpi", type=int, default=110)
    wd = sub.add_parser("words", help="print the text of each page, line by line, as the reader saw it")
    wd.add_argument("file")
    wd.add_argument("--page", type=int, default=0, help="only this page (1-based); 0 means every page")
    tj = sub.add_parser("to-jpeg", help="write an EXIF-rotated JPEG (quality 92) to stdout")
    tj.add_argument("file")
    sp = sub.add_parser("split", help="print the documents found in a combined PDF")
    sp.add_argument("file")
    uz = sub.add_parser("unzip", help="unpack a zip of documents safely")
    uz.add_argument("zip")
    uz.add_argument("outdir")
    uz.add_argument("--max-files", type=int, default=50)
    uz.add_argument("--max-mb", type=int, default=200)
    tr = sub.add_parser("train")
    tr.add_argument("dirs", nargs="+")
    args = ap.parse_args(argv)

    if args.cmd == "extract":
        from .api_core import extract_file

        page_range = None
        if args.pages:
            first, _, last = args.pages.partition("-")
            page_range = (int(first), int(last or first))
        results = []
        for f in args.files:
            try:
                results.append(extract_file(f, page_range=page_range))
            except Exception as exc:  # report, do not crash the batch
                results.append({"file": f, "read_status": "error", "issues": [f"{type(exc).__name__}: {exc}"]})
        payload = results[0] if len(results) == 1 else results
        json.dump(payload, sys.stdout, indent=2 if args.pretty else None)
        sys.stdout.write("\n")
        return 0
    if args.cmd == "render":
        import io

        from .formats import open_image, readable_path

        # A Word file renders from its cached PDF, the same pages the reader read.
        path, kind, _ = readable_path(args.file)
        if kind == "pdf" or kind == "docx":
            import pypdfium2 as pdfium

            img = pdfium.PdfDocument(path)[args.page - 1].render(scale=args.dpi / 72).to_pil()
        else:
            img = open_image(path).convert("RGB")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        sys.stdout.buffer.write(buf.getvalue())
        return 0
    if args.cmd == "to-jpeg":
        import io

        from .formats import open_image

        img = open_image(args.file).convert("RGB")
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=92)
        sys.stdout.buffer.write(buf.getvalue())
        return 0
    if args.cmd == "split":
        import os

        from .formats import HeldFile, readable_path
        from .pages import load_pages
        from .split import describe, plan

        try:
            path, _, _ = readable_path(args.file)
            pages = load_pages(path)
        except HeldFile as exc:
            json.dump({"file": os.path.basename(args.file), "pages": 0, "documents": [], "held": [{"pages": [], "reason": str(exc)}]}, sys.stdout)
            sys.stdout.write("\n")
            return 0
        json.dump(describe(plan(pages), os.path.basename(args.file)), sys.stdout, default=str)
        sys.stdout.write("\n")
        return 0
    if args.cmd == "unzip":
        from .bundle import unzip

        json.dump(unzip(args.zip, args.outdir, args.max_files, args.max_mb * 1024 * 1024), sys.stdout)
        sys.stdout.write("\n")
        return 0
    if args.cmd == "words":
        # Used to check figures a vision model read from a scan: each one must be among these words.
        from .layout import build_lines
        from .pages import load_pages

        pages = load_pages(args.file)
        out = []
        for page in pages:
            if args.page and page.number != args.page:
                continue
            out.append({"number": page.number, "source": page.source, "text": "\n".join(line.text for line in build_lines(page))})
        json.dump({"file": args.file, "pages": out}, sys.stdout)
        sys.stdout.write("\n")
        return 0
    if args.cmd == "serve":
        import uvicorn

        uvicorn.run("docintel.server:app", host=args.host, port=args.port)
        return 0
    if args.cmd == "train":
        from .train import train

        train(args.dirs)
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
