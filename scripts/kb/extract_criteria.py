"""Dump the raw text of every PDF page to a JSON array [{"n": 1, "text": "..."}].

usage: python extract_criteria.py <pdf> <out.json> [--pylib <dir>]
--pylib is a folder holding PyMuPDF (pip install --target <dir> pymupdf).
"""
import json
import sys


def main(argv):
    args = list(argv)
    pylib = None
    if "--pylib" in args:
        i = args.index("--pylib")
        if i + 1 >= len(args):
            sys.exit("--pylib needs a folder")
        pylib = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2:
        sys.exit("usage: extract_criteria.py <pdf> <out.json> [--pylib <dir>]")
    if pylib:
        sys.path.insert(0, pylib)
    import fitz  # PyMuPDF

    pdf, out = args
    with fitz.open(pdf) as doc:
        pages = [{"n": i + 1, "text": page.get_text()} for i, page in enumerate(doc)]
    with open(out, "w", encoding="utf-8") as f:
        json.dump(pages, f, ensure_ascii=False)
    print("wrote", out, len(pages), "pages")


if __name__ == "__main__":
    main(sys.argv[1:])
