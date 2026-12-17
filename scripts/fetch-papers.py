#!/usr/bin/env python3
"""Download extra past papers (question paper + mark scheme) from Physics & Maths Tutor, split them into questions
and write public/refdata/<key>.json in the same shape as the existing papers. Then rebuild the library index:
    python3 -I scripts/fetch-papers.py [--only econ|maths|fm] && npx tsx scripts/build-library.mts
Needs pdftotext (poppler-utils). PDFs go to a temp folder and are deleted after parsing.

Sets added here:
  Economics: Pearson Edexcel AS Economics A (8EC0/01, 8EC0/02) and International A-level Units 1-4 (WEC11-14, 2018 spec).
  Maths:     OCR AS Maths A (H030/01, H030/02).
  Further:   OCR AS Further Maths A (Y531-Y535).
Topics/spec codes are guessed from the nearest already-labelled questions of the same subject (TF-IDF).
"""
import json, math, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "public", "refdata")
PMT = "https://pmt.physicsandmathstutor.com/download/"
PAGE = "https://www.physicsandmathstutor.com/"
UA = {"User-Agent": "Mozilla/5.0 (paper-library builder)"}


def get(url, binary=False):
    req = urllib.request.Request(urllib.parse.quote(url, safe=":/()%"), headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    return data if binary else data.decode("utf-8", "replace")


def links(page):
    html = get(PAGE + page)
    return sorted(set(re.findall(r'https://pmt\.physicsandmathstutor\.com/download/[^"]+?\.pdf', html)))


def pdftext(url, layout=False):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "f.pdf")
        try:
            data = get(url, True)
        except Exception as e:  # noqa: BLE001
            print("   ! download failed", url, e)
            return ""
        if not data.startswith(b"%PDF"):
            return ""
        open(p, "wb").write(data)
        args = ["pdftotext"] + (["-layout"] if layout else []) + [p, "-"]
        return subprocess.run(args, capture_output=True, text=True).stdout


# ---------- Edexcel ----------
NOISE = [r"^PMT$", r"^\*[A-Z]?\d+[A-Z]*\d*\*$", r"DO NOT WRITE IN THIS AREA", r"^Turn over$", r"^BLANK PAGE$",
         r"BEGINS ON THE NEXT PAGE", r"^TOTAL FOR (SECTION|PAPER)", r"^SECTION [A-C]$", r"^Answer ALL questions",
         r"You are advised to spend", r"^Write your answers? in the space", r"answered with a cross in a box", r"put a line through the box",
         r"^answer, put a line", r"mark your new answer with a cross", r"^Use the data to support", r"^in your answers\.?$",
         r"Indicate which question you are answering", r"^If you change your mind", r"^Chosen question number", r"^Question \d+\s*$",
         r"^©", r"Pearson Education Ltd", r"^\.{4,}", r"^\(Total for Question", r"^P\d{5}[A-Z]?$", r"^\d+/\d+/\d+", r"^You may annotate and include diagrams",
         r"^answer all of questions", r"^Answer (ONE|one) question", r"^Read (Figure|the|Extract|Figures)"]
NOISE_RE = [re.compile(x) for x in NOISE]


def clean_lines(text):
    raw = [l.rstrip() for l in text.replace("\x0c", "\n").split("\n")]
    out = []
    for i, l in enumerate(raw):
        s = l.strip().replace("\t", " ")
        if not s:
            out.append("")
            continue
        if any(r.search(s) for r in NOISE_RE):
            continue
        # bare page numbers sit next to barcodes / "Turn over"
        if re.fullmatch(r"\d{1,2}", s):
            near = " ".join(x.strip() for x in raw[max(0, i - 2): i + 3])
            if re.search(r"\*P\d|Turn over|^PMT|PMT$", near):
                continue
        out.append(s)
    txt = "\n".join(out)
    return re.sub(r"\n{3,}", "\n\n", txt).strip()


def edexcel_questions(qp):
    """Each question runs from the end of the previous one to its '(Total for Question N = X marks)' line."""
    text = qp.replace("\x0c", "\n")
    tot = list(re.finditer(r"\(Total for Question (\d{1,2}) = (\d{1,3}) marks?\)", text))
    qs, start, seen = [], 0, set()
    # skip the cover page: start at the first question line
    m = re.search(r"\n\s*1\s+\S", text)
    start = m.start() if m else 0
    for t in tot:
        n = int(t.group(1))
        if n in seen:
            start = t.end()
            continue
        seen.add(n)
        body = clean_lines(text[start:t.start()])
        # drop rubric left over before the question number (section intros)
        mm = re.search(rf"(^|\n){n}\s", body)
        if mm and re.search(r"Extract|Figure", body[: mm.start()] or "") is None:
            body = body[mm.start():].strip()
        qs.append({"number": str(n), "question": body, "marks": int(t.group(2))})
        start = t.end()
    return qs


def split_ms(ms, numbers, layout_text=None):
    """Split a mark scheme into per-question chunks at lines that start with a question label like '6(a)' or '12'."""
    text = layout_text or ms
    lines = text.replace("\x0c", "\n").split("\n")
    nums = set(numbers)
    chunks, cur, started = collections.OrderedDict(), None, False
    for l in lines:
        m = re.match(r"^\s{0,10}(\d{1,2})\s?(\([a-z]\)|[a-z]\b)?(\s?\([ivx]+\))?(\s{2,}|$)", l)
        if m and m.group(1) in nums and (started or m.group(1) == numbers[0]):
            n = m.group(1)
            if cur is None or int(n) >= int(cur):
                cur, started = n, True
        if cur:
            chunks.setdefault(cur, []).append(l.rstrip())
    out = {}
    for n, ls in chunks.items():
        t = "\n".join(ls)
        t = re.sub(r"\n\s*PMT\s*\n", "\n", t)
        t = re.sub(r"\n{3,}", "\n\n", t)
        out[n] = t.strip()[:12000]
    return out


# ---------- OCR ----------
def ocr_questions(qp):
    lines = qp.replace("\x0c", "\n").split("\n")
    body = []
    started = False
    for l in lines:
        s = l.rstrip()
        st = s.strip()
        if not started:
            if re.match(r"^\s{0,8}1\s{2,}\S", s):
                started = True
            else:
                continue
        if re.search(r"^©\s*OCR|^PMT$|Turn over$|END OF QUESTION PAPER|OCR is committed|Copyright Information", st) or re.fullmatch(r"\s{20,}\d{1,2}\s*", s):
            if re.search(r"END OF QUESTION PAPER", st):
                break
            continue
        body.append(s)
    qs, cur, n_expect = [], None, 1
    for s in body:
        m = re.match(r"^\s{0,8}(\d{1,2})(?:\s{2,}(\S.*))?\s*$", s) if n_expect < 10 else re.match(r"^\s{0,8}(\d{1,2})(?:\s+(\S.*))?\s*$", s)
        if m and int(m.group(1)) == n_expect:
            cur = {"number": str(n_expect).zfill(2), "lines": [f"{n_expect}     {m.group(2) or ''}"]}
            qs.append(cur)
            n_expect += 1
            continue
        if cur:
            cur["lines"].append(s)
    out = []
    for q in qs:
        # dedent the layout text a bit
        ls = [re.sub(r"\s{6,}(\[\d+\])\s*$", r"   \1", x).rstrip() for x in q["lines"]]
        ind = min((len(x) - len(x.lstrip()) for x in ls[1:] if x.strip()), default=0)
        ls = [ls[0]] + [x[ind:] if len(x) >= ind else x for x in ls[1:]]
        text = re.sub(r"\n{3,}", "\n\n", "\n".join(ls)).strip()
        marks = sum(int(x) for x in re.findall(r"\[(\d{1,2})\]", text)) or None
        out.append({"number": q["number"], "question": text, "marks": marks})
    return out


def ocr_ms(ms_layout, numbers):
    # OCR schemes label rows "1 (a)", "3 (b) (ii)", "12"; strip the long generic marking instructions first
    i = ms_layout.find("Question")
    m = re.search(r"\n\s{0,6}Question\s+Answer", ms_layout)
    text = ms_layout[m.start():] if m else ms_layout[i:] if i >= 0 else ms_layout
    nums = [str(int(n)) for n in numbers]
    out = split_ms(text, nums, text)
    return {n.zfill(2): v for n, v in out.items()}


# ---------- topics ----------
TOK = re.compile(r"[a-z]{3,}")
STOP = set("the and for that with this which from your what have will been their they than into more using show explain answer marks mark question following figure extract table data give".split())


def toks(t):
    return [w for w in TOK.findall((t or "").lower()) if w not in STOP]


class Topics:
    def __init__(self, subject):
        self.docs = []
        for f in os.listdir(DIR):
            if not f.endswith(".json") or f in ("index.json", "library.json"):
                continue
            try:
                p = json.load(open(os.path.join(DIR, f)))
            except Exception:  # noqa: BLE001
                continue
            if p.get("subject", "Physics") != subject or p.get("source_kind") == "pmt-extra":
                continue
            for q in p.get("questions", []):
                if q.get("topic") and q.get("question"):
                    self.docs.append((collections.Counter(toks(q["question"] + " " + (q.get("mark_scheme") or "")[:1500])), q["topic"], q.get("spec_code")))
        df = collections.Counter()
        for c, _, _ in self.docs:
            df.update(c.keys())
        n = max(1, len(self.docs))
        self.idf = {w: math.log(n / (1 + k)) + 1 for w, k in df.items()}
        self.vecs = [(self._v(c), t, s) for c, t, s in self.docs]

    def _v(self, c):
        v = {w: k * self.idf.get(w, 1.0) for w, k in c.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        return {w: x / norm for w, x in v.items()}

    def guess(self, text):
        if not self.vecs:
            return None, None
        v = self._v(collections.Counter(toks(text)))
        sims = sorted(((sum(x * d.get(w, 0) for w, x in v.items()), t, s) for d, t, s in self.vecs), reverse=True)[:7]
        votes = collections.Counter()
        for sim, t, s in sims:
            votes[(t, s)] += sim
        (t, s), _ = votes.most_common(1)[0]
        return t, s


# ---------- sets ----------
def series_of(name):
    m = re.search(r"(January|June|October|November|Nov|Specimen|Sample)\s*(\d{4})?", name)
    if not m:
        return None
    mon = {"Nov": "November"}.get(m.group(1), m.group(1))
    return f"{mon} {m.group(2)}".strip() if m.group(2) else mon


def pair(urls, qp_pat, ms_pat):
    qps, mss = {}, {}
    for u in urls:
        name = urllib.parse.unquote(u.rsplit("/", 1)[-1])
        s = series_of(name)
        if not s:
            continue
        if re.search(qp_pat, u):
            qps[s] = u
        elif re.search(ms_pat, u):
            mss[s] = u
    return [(s, qps[s], mss.get(s)) for s in sorted(qps)]


def keypart(series):
    return series.replace(" ", "")


def write_paper(meta, qs, topics):
    for q in qs:
        t, s = topics.guess(q["question"] + " " + (q.get("mark_scheme") or "")[:1500])
        q["topic"], q["spec_code"] = t, s
    p = dict(meta, questions=qs)
    json.dump(p, open(os.path.join(DIR, meta["key"] + ".json"), "w"), ensure_ascii=False)
    # list it for School › Reference "load past papers" (api/reference/seed)
    ip = os.path.join(DIR, "index.json")
    idx = [x for x in json.load(open(ip)) if x["key"] != meta["key"]]
    idx.append({"key": meta["key"], "title": meta["title"], "n": len(qs), "has": meta["has"]})
    json.dump(idx, open(ip, "w"))
    print(f"   {meta['key']}: {len(qs)} questions, {sum(q['marks'] or 0 for q in qs)} marks")


def econ():
    topics = Topics("Economics")
    sets = [
        ("past-papers/a-level-economics/edexcel-a-paper-1-as/", "as1", "8EC0/01", "AS", "Paper 1: Introduction to markets and market failure", "Pearson Edexcel AS Economics A"),
        ("past-papers/a-level-economics/edexcel-a-paper-2-as/", "as2", "8EC0/02", "AS", "Paper 2: The UK economy – performance and policies", "Pearson Edexcel AS Economics A"),
        ("past-papers/a-level-economics/edexcel-unit-1/", "ial1", "WEC11/01", "IAL", "Unit 1: Markets in action", "Pearson Edexcel International A-level Economics"),
        ("past-papers/a-level-economics/edexcel-unit-2/", "ial2", "WEC12/01", "IAL", "Unit 2: Macroeconomic performance and policy", "Pearson Edexcel International A-level Economics"),
        ("past-papers/a-level-economics/edexcel-unit-3/", "ial3", "WEC13/01", "IAL", "Unit 3: Business behaviour", "Pearson Edexcel International A-level Economics"),
        ("past-papers/a-level-economics/edexcel-unit-4/", "ial4", "WEC14/01", "IAL", "Unit 4: Developments in the global economy", "Pearson Edexcel International A-level Economics"),
    ]
    for page, tag, ref, level, paper, board_title in sets:
        urls = links(page)
        if tag.startswith("ial"):
            urls = [u for u in urls if "/Edexcel-IAL/2018/" in u]  # current IAL spec only
            pairs = pair(urls, r"/QP/", r"/MS/")
        else:
            pairs = pair(urls, r" QP ", r" MS ")
        print(f"{tag}: {len(pairs)} papers")
        for series, qpu, msu in pairs:
            key = f"edexcel-econ-{tag}-{keypart(series)}"
            if os.path.exists(os.path.join(DIR, key + ".json")) and "--force" not in sys.argv:
                continue
            qs = edexcel_questions(pdftext(qpu))
            if not qs:
                print("   ! no questions", key)
                continue
            if msu:
                ms = split_ms(None, [q["number"] for q in qs], pdftext(msu, layout=True))
                for q in qs:
                    q["mark_scheme"] = ms.get(q["number"], "")
            write_paper({"subject": "Economics", "board": "Pearson Edexcel", "source": "https://www.physicsandmathstutor.com", "source_kind": "pmt-extra",
                         "key": key, "title": f"{board_title} {paper.split(':')[0]} ({ref}), {series}", "level": level, "paper": paper, "ref": ref,
                         "series": series, "year": (re.search(r"\d{4}", series) or [""])[0][-2:], "code": ref, "has": {"QP": True, "MS": bool(msu), "ER": False},
                         "general_report": ""}, qs, topics)


def ocr(subject, sets, tagbase):
    topics = Topics(subject)
    for page, folder, tag, ref, paper, title in sets:
        urls = [u for u in links(page) if f"/{folder}/" in u]
        if not any("/QP/" in u for u in urls):  # some listings only link model answers; probe the usual names
            urls = []
            for s in ["June 2018", "June 2019", "Nov 2020", "Nov 2021", "June 2022", "June 2023", "June 2024", "June 2025", "Sample"]:
                for kind in ("QP", "MS"):
                    urls.append(f"{PMT}Maths/A-level/Papers/OCR/{folder}/{kind}/{s} {kind}.pdf")
        pairs = pair(urls, r"/QP/", r"/MS/")
        print(f"{tag}: {len(pairs)} candidate papers")
        for series, qpu, msu in pairs:
            key = f"{tagbase}-{tag}-{keypart(series)}"
            if os.path.exists(os.path.join(DIR, key + ".json")) and "--force" not in sys.argv:
                continue
            qp = pdftext(qpu, layout=True)
            if not qp:
                continue
            qs = ocr_questions(qp)
            if not qs:
                print("   ! no questions", key)
                continue
            if msu:
                ms = ocr_ms(pdftext(msu, layout=True), [q["number"] for q in qs])
                for q in qs:
                    q["mark_scheme"] = ms.get(q["number"], "")
            write_paper({"subject": subject, "board": "OCR", "source": "https://www.physicsandmathstutor.com", "source_kind": "pmt-extra",
                         "key": key, "title": f"{title} ({ref}), {series}", "level": "AS", "paper": paper, "ref": ref, "series": series,
                         "year": (re.search(r"\d{4}", series) or [""])[0][-2:], "code": ref, "has": {"QP": True, "MS": bool(msu), "ER": False},
                         "general_report": ""}, qs, topics)


def maths():
    ocr("Maths", [
        ("maths-revision/a-level-ocr/papers-as/", "AS-Paper-1", "as1", "H230/01", "AS Paper 1: Pure and statistics", "OCR AS Mathematics A Paper 1"),
        ("maths-revision/a-level-ocr/papers-as/", "AS-Paper-2", "as2", "H230/02", "AS Paper 2: Pure and mechanics", "OCR AS Mathematics A Paper 2"),
    ], "ocr-maths")


def fm():
    page = "maths-revision/a-level-ocr/papers-further-as/"
    ocr("Further Maths", [
        (page, "Pure-Core-AS", "y531", "Y531", "AS Pure Core", "OCR AS Further Mathematics A Pure Core"),
        (page, "Statistics-AS", "y532", "Y532", "AS Statistics", "OCR AS Further Mathematics A Statistics"),
        (page, "Mechanics-AS", "y533", "Y533", "AS Mechanics", "OCR AS Further Mathematics A Mechanics"),
        (page, "Discrete-AS", "y534", "Y534", "AS Discrete Mathematics", "OCR AS Further Mathematics A Discrete"),
        (page, "Additional-Pure-AS", "y535", "Y535", "AS Additional Pure", "OCR AS Further Mathematics A Additional Pure"),
    ], "ocr-fm")


def econ_refresh():
    """Re-read the A-level (9EC0) question papers with this parser: the first import lost some questions' text and
    put Section B extracts on the wrong question. Topics, spec codes, mark schemes and examiner notes are kept."""
    for n in (1, 2, 3):
        for u in links(f"past-papers/a-level-economics/edexcel-a-paper-{n}/"):
            name = urllib.parse.unquote(u.rsplit("/", 1)[-1])
            if " QP " not in name:
                continue
            s = series_of(name)
            key = f"edexcel-econ-0{n}-{keypart(s).replace('June2020', 'June2020')}"
            path = os.path.join(DIR, key + ".json")
            if not os.path.exists(path):
                print("   ? no file for", key)
                continue
            p = json.load(open(path))
            new = {q["number"]: q for q in edexcel_questions(pdftext(u))}
            fixed = 0
            for q in p["questions"]:
                nq = new.get(q["number"])
                if not nq or len(nq["question"]) < 40:
                    continue
                q["question"], q["marks"] = nq["question"], nq["marks"]
                fixed += 1
            json.dump(p, open(path, "w"), ensure_ascii=False)
            print(f"   {key}: {fixed}/{len(p['questions'])} re-read", [(q["number"], q["marks"]) for q in p["questions"]])


OCR_FOLDERS = {"01": "Paper-1", "02": "Paper-2", "03": "Paper-3", "as1": "AS-Paper-1", "as2": "AS-Paper-2",
               "Y540": "Pure-Core-1", "Y541": "Pure-Core-2", "Y542": "Statistics", "Y543": "Mechanics", "Y544": "Discrete", "Y545": "Additional-Pure",
               "y531": "Pure-Core-AS", "y532": "Statistics-AS", "y533": "Mechanics-AS", "y534": "Discrete-AS", "y535": "Additional-Pure-AS"}


def ocr_refresh():
    """Re-read OCR Maths/Further Maths question papers with the font-aware extractor (scripts/ocr_maths_text.py), so
    symbols, powers and fractions come out right. Topics, spec codes, mark schemes and examiner notes are kept; a
    question is only replaced when its marks still add up to the same total."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("omt", os.path.join(os.path.dirname(os.path.abspath(__file__)), "ocr_maths_text.py"))
    omt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(omt)
    for f in sorted(os.listdir(DIR)):
        m = re.match(r"ocr-(maths|fm)-([A-Za-z0-9]+)-(.+)\.json$", f)
        if not m:
            continue
        kind, code, ser = m.groups()
        folder = OCR_FOLDERS.get(code)
        if not folder:
            continue
        ser = re.sub(r"^(June|Nov|November)(\d{4})$", lambda x: f"{'Nov' if x.group(1).startswith('Nov') else 'June'} {x.group(2)}", ser)
        base = f"{PMT}Maths/A-level/Papers/{'OCR' if kind == 'maths' else 'OCR-Further'}/{folder}/QP/{ser} QP.pdf"
        with tempfile.TemporaryDirectory() as d:
            pth = os.path.join(d, "q.pdf")
            try:
                data = get(base, True)
            except Exception as e:  # noqa: BLE001
                print("   ! no PDF", f, e)
                continue
            if not data.startswith(b"%PDF"):
                print("   ! not a PDF", f)
                continue
            open(pth, "wb").write(data)
            text = omt.pdf_text(pth)
        new = {q["number"]: q for q in ocr_questions(text)}
        p = json.load(open(os.path.join(DIR, f)))
        fixed = 0
        for q in p["questions"]:
            nq = new.get(q["number"].zfill(2))
            if not nq or len(nq["question"]) < 20:
                continue
            if q.get("marks") is not None and nq["marks"] not in (None, q["marks"]):
                continue
            q["question"] = nq["question"]
            fixed += 1
        json.dump(p, open(os.path.join(DIR, f), "w"), ensure_ascii=False)
        print(f"   {f}: {fixed}/{len(p['questions'])} re-read")


if __name__ == "__main__":
    if "--refresh-ocr" in sys.argv:
        ocr_refresh()
        sys.exit()
    if "--refresh-econ" in sys.argv:
        econ_refresh()
        sys.exit()
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    for name, fn in (("econ", econ), ("maths", maths), ("fm", fm)):
        if not only or only == name:
            fn()
