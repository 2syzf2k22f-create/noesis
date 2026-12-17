"""Attach the source material (Figures and Extracts) to Edexcel economics data-response questions.

Older papers print the extracts inside the question paper, just before the questions; 2025 papers and the
International A-level put them in a Source Booklet appended to the PDF. Either way, the questions say "with
reference to Extract A / the information provided", so the library needs them alongside the question.

For each question paper PDF (named <paper key>.pdf, the same key as public/refdata/<key>.json) this:
  - finds the pages that carry Figures / Extracts, and which question they are for ("before answering Question 6");
  - crops each page to its content (no barcodes, page numbers, PMT stamps or "DO NOT WRITE" strips) and stops
    above any question text on the same page;
  - saves the crops as images under public/refdata/src/ (they keep line numbers, tables and charts exactly as printed);
  - stores {sources: [{src, w, h}], source_text} on the question, and trims the question text to its parts.

Usage: python3 -I scripts/econ_sources.py <dir of question-paper PDFs>
"""
import json
import os
import re
import sys

import pymupdf
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = os.path.join(ROOT, "public", "refdata")
OUT = os.path.join(REF, "src")

HEAD = re.compile(r"^\s*(Figure\s+\d+\b|Extract\s+[A-H]\b(?!\s+adapted)|Table\s+\d+\s*[:.])")
QREF = re.compile(r"(?:before answering|for use with|answering)\s+Questions?\s+(\d{1,2})", re.I)
QHEAD = re.compile(r"^\s*Question\s+(\d{1,2})\s*$")
# A question part or the rubric that starts the questions: where source material on a page ends.
QSTART = re.compile(r"^\s*(\d{1,2}\s*)?\(\s?[a-h]\s?\)\s+\S|^\s*Answer ALL Questions?|^\s*EITHER\s*$")
NOISE = re.compile(r"^\s*(\*[A-Z]?\d+[A-Z0-9]*\*|PMT|Turn over|P\d{5}[A-Z]{0,3}\d*|DO NOT WRITE IN THIS AREA.*|©.*Pearson.*|BLANK PAGE|"
                   r"Y:\d.*|Source Booklet|Do not return this Booklet.*|PhysicsAndMathsTutor\.com)\s*$")
DOTS = re.compile(r"\.{6,}|(\. ){6,}")


def lines_of(page):
    """Text lines with their boxes, top to bottom (horizontal text only)."""
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            if abs(l["dir"][1]) > 0.1:  # rotated margin text ("DO NOT WRITE IN THIS AREA")
                continue
            t = "".join(s["text"] for s in l["spans"]).strip()
            if t:
                out.append((t, pymupdf.Rect(l["bbox"])))
    out.sort(key=lambda x: (round(x[1].y0), x[1].x0))
    return out


def page_kind(page):
    ls = lines_of(page)
    text = "\n".join(t for t, _ in ls)
    if re.search(r"Acknowledgements", text):
        return None, ls, text
    dots = sum(1 for t, _ in ls if DOTS.search(t))
    has_head = any(HEAD.match(t) for t, _ in ls)
    return ("source" if has_head and dots < 3 else None), ls, text


def crop(page, ls):
    """Content box: from the 'Question N' heading (or first real line) down to just above any question text."""
    W, H = page.rect.width, page.rect.height
    # bare numbers are page numbers at the top/bottom, but line numbers ("Extract A, line 7") in the margin
    real = [(t, r) for t, r in ls if not NOISE.match(t) and r.y0 > 25 and r.y1 < H - 25
            and not (re.fullmatch(r"\d{1,3}", t) and (r.y0 < 75 or r.y1 > H - 60))]
    if not real:
        return None
    top = real[0][1].y0
    qh = next((r.y0 for t, r in real if QHEAD.match(t)), None)
    if qh is not None:
        top = qh
    else:
        fh = next((r.y0 for t, r in real if HEAD.match(t)), None)
        rub = [r.y0 for t, r in real if re.match(r"^(SECTION [A-C]|Read |Study |Write your answers|You are advised|Answer ALL)", t)]
        if fh is not None and rub and all(y < fh for y in rub):
            top = min(fh, min((r.y0 for t, r in real if r.y0 > max(rub) + 1), default=fh))
    bottom = H - 20
    for t, r in real:
        if r.y0 > top + 30 and QSTART.match(t):
            bottom = r.y0 - 4
            break
    keep = [r for t, r in real if top - 1 <= r.y0 and r.y1 <= bottom + 2]
    # charts and tables are drawings: include those inside the band
    for d in page.get_drawings():
        rr = d["rect"]
        if rr.y0 >= top - 2 and rr.y1 <= bottom + 2 and rr.width < W - 40 and rr.x0 > 20 and rr.x1 < W - 20:
            keep.append(rr)
    for im in page.get_image_info():
        rr = pymupdf.Rect(im["bbox"])
        if rr.y0 >= top - 2 and rr.y1 <= bottom + 2 and rr.height > 20:
            keep.append(rr)
    if not keep:
        return None
    box = pymupdf.Rect(keep[0])
    for r in keep[1:]:
        box |= r
    box = pymupdf.Rect(max(0, box.x0 - 8), max(0, box.y0 - 8), min(W, box.x1 + 8), min(H, box.y1 + 8))
    return box if box.height > 40 else None


def clean_text(page, box):
    t = page.get_text("text", clip=box)
    out = [l.rstrip() for l in t.split("\n") if l.strip() and not NOISE.match(l)]
    return "\n".join(out)


def trim_question(text, n):
    """Data-response text is: the extracts (now shown as images), then a list of parts, then each part again with
    its answer lines. Keep just the parts listing."""
    first = re.search(rf"(^|\n)\s*({n}\s*)?\(a\)", text)
    if not first:
        return text
    body = text[first.start():].lstrip("\n")
    again = [m.start() for m in re.finditer(r"(^|\n)\s*(\d{1,2}\s*)?\(a\)", body)]
    if len(again) > 1 and re.search(r"\(b\)", body[: again[1]]):
        body = body[: again[1]]
    def keep(l):
        t = l.strip()
        if DOTS.search(t) or re.match(r"^(Study|Read) .*before answering", t):
            return False
        if t and sum(c in "!\"#$%&'()*+,-./:;<=>?@[]^_`{|}~" for c in t) > len(t) * 0.35 and not re.fullmatch(r"\(\d{1,2}\)", t):
            return False  # text in an unmapped font (specimen papers) reads as punctuation soup
        if re.fullmatch(r"\d{1,2}|[^\w\s]{1,3}\w?|\w?[^\w\s]{1,3}", t) and not re.fullmatch(r"\(\d{1,2}\)|\([a-h]\)", t):
            return False  # page numbers and stray glyphs
        return True
    body = "\n".join(l for l in body.split("\n") if keep(l))
    return re.sub(r"\n{3,}", "\n\n", body).strip()


def run(pdf_dir):
    os.makedirs(OUT, exist_ok=True)
    done = 0
    for f in sorted(os.listdir(pdf_dir)):
        if not f.endswith(".pdf"):
            continue
        key = f[:-4]
        jp = os.path.join(REF, key + ".json")
        if not os.path.exists(jp):
            continue
        paper = json.load(open(jp))
        dr = {q["number"].lstrip("0"): q for q in paper["questions"] if (q.get("marks") or 0) >= 20}
        doc = pymupdf.open(os.path.join(pdf_dir, f))
        cur, found = None, {}
        for i, page in enumerate(doc):
            kind, ls, text = page_kind(page)
            # "before answering Question N" names the question; a bare "Question N" heading only counts on a
            # source page (answer pages list "Question 13 / Question 14" for the essay choice).
            m = QREF.search(text)
            if m:
                cur = m.group(1)
            if kind != "source":
                continue
            for t, _ in ls:
                mm = QHEAD.match(t)
                if mm:
                    cur = mm.group(1)
            target = cur if cur in dr else (next(iter(dr)) if len(dr) == 1 else None)
            if target is None:
                # no "Question N" marker: the next data-response question after this page
                later = [n for n in dr if any(re.search(rf"(^|\n)\s*{n}\s*\(a\)", doc[j].get_text()) for j in range(i, min(i + 6, len(doc))))]
                target = later[0] if later else None
            if target is None:
                continue
            box = crop(page, ls)
            if box is None:
                continue
            found.setdefault(target, []).append((i, box))
        for n, items in found.items():
            q = dr[n]
            srcs, texts = [], []
            for k, (i, box) in enumerate(items):
                page = doc[i]
                pix = page.get_pixmap(clip=box, matrix=pymupdf.Matrix(2, 2), alpha=False)
                img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                name = f"{key}-q{n}-{k + 1}.webp"
                img.save(os.path.join(OUT, name), "WEBP", quality=65, method=6)
                srcs.append({"src": f"/refdata/src/{name}", "w": pix.width, "h": pix.height})
                texts.append(clean_text(page, box))
            q["sources"] = srcs
            q["source_text"] = "\n\n".join(texts)[:20000]
            q["question"] = trim_question(q["question"], n)
            done += 1
        if found:
            json.dump(paper, open(jp, "w"), ensure_ascii=False)
        print(key, {n: len(v) for n, v in found.items()}, "| no sources for", [n for n in dr if n not in found] or "-")
    print("questions with sources:", done)


if __name__ == "__main__":
    run(sys.argv[1])
