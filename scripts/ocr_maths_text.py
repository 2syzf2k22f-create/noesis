"""Font-aware text for OCR maths papers. Their maths is set in MathMagic/MathType symbol fonts, which plain
pdftotext reads as ordinary letters ("^x + 1h" for "(x + 1)", "G" for "≤", "f l(x)" for "f′(x)", "x 2" for "x²").
This reads each character with its font, size and baseline, maps the symbol fonts to the real characters and
writes powers/indices as superscripts/subscripts, keeping a pdftotext -layout-like spacing so the question
splitter in fetch-papers.py works unchanged."""
import re
import pymupdf

SUP = str.maketrans("0123456789+-−=()niaxyk", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱᵃˣʸᵏ")
SUB = str.maketrans("0123456789+-−=()aeoxnr", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₒₓₙᵣ")
GREEK = dict(zip("abgdezhqiklmnxoprstufcywJ", "αβγδεζηθικλμνξοπρστυφχψωϑ"))
GREEK_CAP = dict(zip("ABGDEZHQIKLMNXOPRSTUFCYW", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"))
# MathMagic Greek runs through the alphabet with the variant forms in place: a α, b β, c γ, d δ, e ε, f ϵ, g ζ,
# h η, i θ, j ϑ, k ι, l κ, m λ, n μ, o ν, p ξ, q ο, r π, s ϖ, t ρ, u ϱ, v σ, w ς, x τ, y υ, z φ (checked on real
# papers: roots α β γ δ, re^iθ, Po(λ), N(μ, σ²), πr²); capitals are the Greek capitals
MM_GREEK = {**dict(zip("abcdefghijklmnopqrstuvwxyz", "αβγδεϵζηθϑικλμνξοπϖρϱσςτυφ")),
            "A": "φ", "B": "χ", "C": "ψ", "D": "ω", "G": "Γ", "L": "Λ", "P": "Π", "S": "Σ", "F": "Φ", "W": "Ω", "Q": "Θ", "X": "Ξ", "Y": "Ψ", "U": "Υ", "J": "Δ"}
FONT_MAPS = [
    (r"^MMVariable", {"^": "(", "h": ")", "c": "[", "m": "]", "/": "Σ", "y": "∫", "e": "{", "o": "}", "_": "|", "b": "|", "k": "√", "{": "(", "}": ")"}),
    (r"^MMEtc", {"l": "′", "ll": "″", "f": "…", "o": "°", "c": "·", "$": "^"}),
    (r"^MMRelation", {"G": "≤", "H": "≥", "1": "<", "2": ">", "+": "~", "!": "∈", "Y": "≠", "=": "=", "/": "≈", "?": "≡", "j": "⊂", "J": "⊆"}),
    (r"^MMExtra", {"1": "<", "2": ">", "#": "×", "'": "±", "!": "→", "$": "÷", "-": "−", "c": "·"}),
    (r"^MMArrow", {'"': "→", "&": "⇒", "%": "⇔", "!": "←", "+": "⇐", "'": "↔"}),
    (r"^MMaFermat", {"N": "ℕ", "Z": "ℤ", "Q": "ℚ", "R": "ℝ", "C": "ℂ"}),
    (r"^MMGreek", MM_GREEK),
    (r"^MMMisc", {"!": "∞", "3": "∴"}),
    (r"^Symbol|^SymbolMT|Symbol$", {**GREEK, **GREEK_CAP, "£": "≤", "³": "≥", "¹": "≠", "»": "≈", "®": "→", "Þ": "⇒", "Û": "⇔", "´": "×", "±": "±", "¥": "∞", "Î": "∈", "Ö": "√", "ò": "∫", "å": "Σ", "-": "−", "¢": "′", "²": "″", "×": "·", "~": "∼"}),
    (r"^MT ?Extra|MTExtra", {"$": "…", "&": "…", "¢": "′", "(": "(", ")": ")", "®": "→", "\u00e5": "Σ"}),
]


def mapchar(font, c):
    for pat, table in FONT_MAPS:
        if re.search(pat, font):
            return table.get(c, c)
    if 0xE000 <= ord(c) <= 0xF8FF:  # private-use glyphs (tick boxes etc.)
        return ""
    return c


def fractions(page, chars):
    """A fraction is a short horizontal bar with text just above and just below it: replace those characters with one
    "num/den" token sitting on the bar's line."""
    bars, verts = [], []
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] == "l" and abs(it[1].x - it[2].x) < 0.6:
                verts.append((it[1].x, min(it[1].y, it[2].y), max(it[1].y, it[2].y)))
            elif it[0] == "re" and it[1].width < 1.2:
                verts.append((it[1].x0, it[1].y0, it[1].y1))
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                a, b = it[1], it[2]
                if abs(a.y - b.y) < 0.6 and 3 < abs(b.x - a.x) < 160:
                    bars.append((min(a.x, b.x), max(a.x, b.x), a.y))
            elif it[0] == "re":
                r = it[1]
                if r.height < 1.2 and 3 < r.width < 160:
                    bars.append((r.x0, r.x1, (r.y0 + r.y1) / 2))
    used = set()
    out = []
    def table_rule(x0, x1, y):
        # table grid lines meet vertical lines or continue into other horizontal ones
        if any(abs(vx - x0) < 2.5 or abs(vx - x1) < 2.5 for vx, vy0, vy1 in verts if vy0 - 2 <= y <= vy1 + 2):
            return True
        return any((abs(bx1 - x0) < 2.5 or abs(bx0 - x1) < 2.5) and abs(by - y) < 1 for bx0, bx1, by in bars)
    for x0, x1, y in bars:
        if x1 - x0 > 90 or table_rule(x0, x1, y):
            continue
        under = [i for i, c in enumerate(chars) if i not in used and x0 - 1 <= (c["x"] + c["x1"]) / 2 <= x1 + 1 and c["size"] * 0.55 < c["y"] - y < c["size"] * 1.25]
        num = [i for i, c in enumerate(chars) if i not in used and x0 - 1 <= (c["x"] + c["x1"]) / 2 <= x1 + 1 and 0 < y - c["y"] < c["size"] * 0.9]
        den = [i for i, c in enumerate(chars) if i not in used and x0 - 1 <= (c["x"] + c["x1"]) / 2 <= x1 + 1 and 0 < c["y"] - y < c["size"] * 1.6]
        if not num and under and len(under) <= 30:
            # an overline with no numerator is the top of a square root sign
            cs = sorted((chars[i] for i in under), key=lambda c: c["x"])
            used.update(under)
            body, last = "", None
            for c in cs:
                if last is not None and c["x"] - last > c["size"] * 0.2:
                    body += " "
                body += c["c"].translate(SUP) if c["size"] < max(k["size"] for k in cs) * 0.8 else c["c"]
                last = c["x1"]
            body = body.strip()
            out.append({"c": "√" + (body if re.fullmatch(r"[\w.]+", body) else f"({body})"), "x": x0 - 6, "x1": x1, "y": cs[0]["y"], "size": max(k["size"] for k in cs), "font": "frac"})
            continue
        if not num or not den or len(num) > 14 or len(den) > 14:
            continue
        def txt(ids):
            cs = sorted((chars[i] for i in ids), key=lambda c: c["x"])
            base = max(c["size"] for c in cs)
            s, last = "", None
            for c in cs:
                if last is not None and c["x"] - last > c["size"] * 0.2:
                    s += " "
                ch = c["c"]
                if c["size"] < base * 0.8:
                    ch = ch.translate(SUP)
                s += ch
                last = c["x1"]
            s = s.strip()
            return s if re.fullmatch(r"[\w⁰¹²³⁴⁵⁶⁷⁸⁹√π′.]+", s) else f"({s})"
        n, dn = txt(num), txt(den)
        used.update(num); used.update(den)
        size = max(chars[i]["size"] for i in num + den)
        out.append({"c": f"{n}/{dn}", "x": x0, "x1": x1, "y": y + size * 0.3, "size": size, "font": "frac"})
    return [c for i, c in enumerate(chars) if i not in used] + out


def page_lines(page):
    chars = []
    for b in page.get_text("rawdict")["blocks"]:
        for l in b.get("lines", []):
            if abs(l.get("dir", (1, 0))[1]) > 0.1:  # rotated margin text
                continue
            for s in l["spans"]:
                for ch in s["chars"]:
                    c = mapchar(s["font"], ch["c"])
                    if not c or not c.strip():  # spacing comes from the gaps between characters
                        continue
                    x0, y0, x1, y1 = ch["bbox"]
                    chars.append({"c": c, "x": x0, "x1": x1, "y": ch["origin"][1], "size": s["size"], "font": s["font"]})
    if not chars:
        return []
    chars = fractions(page, chars)
    body = sorted(ch["size"] for ch in chars if not ch["c"].isspace())
    main = body[len(body) // 2] if body else 11
    big = [ch for ch in chars if ch["size"] >= main * 0.8 or ch["font"] == "frac"]
    small = [ch for ch in chars if ch["size"] < main * 0.8 and ch["font"] != "frac"]
    # baselines of full-size text
    ys = sorted(set(round(ch["y"], 1) for ch in big))
    rows = []
    for y in ys:
        if rows and abs(y - rows[-1][-1]) <= 1.5:
            rows[-1].append(y)
        else:
            rows.append([y])
    base = [sum(r) / len(r) for r in rows]
    lines = {i: [] for i in range(len(base))}
    orphans = []
    for ch in big:
        i = min(range(len(base)), key=lambda k: abs(base[k] - ch["y"]))
        lines[i].append(dict(ch, kind="n"))
    for ch in small:
        # a small character belongs to the line whose baseline is just below (superscript) or just above (subscript)
        best, kind = None, None
        for i, by in enumerate(base):
            d = ch["y"] - by
            if -main * 1.1 <= d <= -1.0 and (best is None or abs(d) < abs(ch["y"] - base[best])):
                best, kind = i, "sup"
            elif 1.0 < d <= main * 0.55 and best is None:
                best, kind = i, "sub"
            elif abs(d) <= 1.0:
                best, kind = i, "n"
        if best is None:
            orphans.append(ch)
            continue
        lines[best].append(dict(ch, kind=kind))
    # orphan small characters (stacked fraction parts, footnotes) make their own lines
    for ch in orphans:
        i = len(base)
        base.append(ch["y"])
        lines[i] = [dict(ch, kind="n")]
    left = min(ch["x"] for ch in chars)
    unit = main * 0.5
    out = []
    for i in sorted(lines, key=lambda k: base[k]):
        cs = sorted(lines[i], key=lambda c: c["x"])
        if not cs:
            continue
        s, last_x1, kind = " " * max(0, round((cs[0]["x"] - left) / unit)), None, "n"
        for ch in cs:
            if last_x1 is not None:
                gap = ch["x"] - last_x1
                if gap > unit * 2.2:
                    s += " " * max(2, round(gap / unit))
                elif gap > ch["size"] * 0.18 and ch["kind"] == "n" and not s.endswith(" "):
                    s += " "
            c = ch["c"]
            if ch["kind"] == "sup":
                t = c.translate(SUP)
                c = t if t != c or c in "⁰¹²³⁴⁵⁶⁷⁸⁹" else ("^" + c if kind != "sup" else c)
            elif ch["kind"] == "sub":
                t = c.translate(SUB)
                c = t if t != c else ("_" + c if kind != "sub" else c)
            kind = ch["kind"]
            s += c
            last_x1 = ch["x1"]
        out.append(s.rstrip())
    # rotated margin text comes out one character per line, drifting right: drop those stubs
    return [l for l in out if len(l.strip()) > 2 or len(l) - len(l.lstrip()) <= 8 or re.fullmatch(r"\s*\[\d+\]", l)]


def pdf_text(path):
    doc = pymupdf.open(path)
    pages = ["\n".join(page_lines(p)) for p in doc]
    t = "\f".join(pages)
    # runs of 3+ one/two-character lines are rotated footer text ("©", "O", "C", "R", "2", "0"…)
    ls, keep, i = t.split("\n"), [], 0
    while i < len(ls):
        j = i
        while j < len(ls) and 0 < len(ls[j].strip()) <= 2 and not re.fullmatch(r"\s?\d{1,2}", ls[j]):
            j += 1
        if j - i >= 3:
            i = j
            continue
        keep.append(ls[i])
        i += 1
    t = "\n".join(keep)
    # space out + and − like the printed paper: "x² +y² -4x+ky" -> "x² + y² − 4x + ky"
    t = re.sub(r"(?<=[\w⁰¹²³⁴⁵⁶⁷⁸⁹ⁿˣ)′π√θ]) ?\+ ?(?=[\w(√π])", " + ", t)
    t = re.sub(r"(?<=[\d⁰¹²³⁴⁵⁶⁷⁸⁹ⁿˣ)πθ]) ?- ?(?=[\d(√πxyzθ])", " − ", t)
    t = re.sub(r"(?<=[a-z]) - (?=[\d(x])", " − ", t)
    t = re.sub(r"(?<![A-Za-z])(\d*[a-z]) ?- ?(?=[\d(])", r"\1 − ", t)
    t = re.sub(r"\s*P?PMM?TT?\s*$", "", t, flags=re.M)
    t = re.sub(r"\(\s+", "(", t)
    t = re.sub(r"(?<=\S)\s+\)", ")", t)
    return t


if __name__ == "__main__":
    import sys
    print(pdf_text(sys.argv[1]))
