"""Namensregeln, Suche, Links, Tags, Aufgaben und Termine. Gegenstück zu web/js/parse.js."""
import calendar
import re
import unicodedata
from datetime import date, timedelta

RESERVED = re.compile(r"^(con|prn|aux|nul|com[1-9]|lpt[1-9])$", re.I)


def nfc(s):
    return unicodedata.normalize("NFC", s)


def sanitize_name(name):
    n = nfc(str(name or ""))
    n = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "-", n)
    n = re.sub(r"\s+", " ", n).strip().lstrip(".").rstrip(". ")
    if len(n) > 120:
        n = n[:120].strip()
    n = n or "Unbenannt"
    return n + "_" if RESERVED.match(n) else n


def sanitize_id(page_id):
    return ":".join(sanitize_name(s.strip()) for s in str(page_id or "").split(":") if s.strip())


def is_valid_id(page_id):
    return bool(page_id) and isinstance(page_id, str) and all(s and s == sanitize_name(s) for s in page_id.split(":"))


def leaf_of(i):
    return i.rsplit(":", 1)[-1]


def parent_of(i):
    return i.rsplit(":", 1)[0] if ":" in i else ""


def key(i):
    return nfc(i).lower()


def fold(s):
    """Kleinschreibung ohne Akzente; die Länge bleibt gleich, damit Trefferpositionen stimmen."""
    if s.isascii():
        return s.lower()
    out = []
    for ch in s:
        f = "".join(c for c in unicodedata.normalize("NFD", ch) if not "\u0300" <= c <= "\u036f").lower()
        out.append(f if len(f) == len(ch) else ch)
    return "".join(out)


def mask_code(text):
    lines = text.split("\n")
    fence = None
    for i, line in enumerate(lines):
        m = re.match(r"\s{0,3}(`{3,}|~{3,})", line)
        if fence:
            if m and m[1][0] == fence[0] and len(m[1]) >= len(fence) and re.match(r"\s{0,3}[`~]+\s*$", line):
                fence = None
            lines[i] = " " * len(line)
        elif m:
            fence = m[1]
            lines[i] = " " * len(line)
        else:
            lines[i] = re.sub(r"(`+)[^`\n]*?\1", lambda x: " " * len(x[0]), line)
    return "\n".join(lines)


WIKI = re.compile(r"\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]*?))?\]\]")
TASK = re.compile(r"^(\s*)(?:[-*+]|\d+[.)])\s+\[( |x|X)\]\s+(.*)$")
HEAD = re.compile(r"^(#{1,6})\s")
TAG = re.compile(r"(?<![\w#@/&\\.])[#@]([^\W\d_][\w/-]*)")
RECUR = re.compile(r"\[(?:r|wiederholt):([^\]]{1,40})\]", re.I)
DUE = re.compile(r"(?:\[d:\s*|📅\s*)(\d{4}-\d{2}-\d{2})\]?")
TDATE = re.compile(r"\[t:\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})\]")
SIZE = re.compile(r"\[g:\s*(klein|mittel|groß)\]")
# Aufgabenordner, in dem eine Aufgabe zusätzlich erscheint; die Zeile bleibt auf ihrer Seite
FOLDER = re.compile(r"\[o:\s*([^\[\]]{1,120})\]")
# alle Datumsangaben, die an einer Aufgabe stehen können
MARK = re.compile(r"\[d:\s*\d{4}-\d{2}-\d{2}\]|📅\s*\d{4}-\d{2}-\d{2}|\[t:\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})\]")
EXTERNAL = re.compile(r"^(?:[a-z][a-z0-9+.-]*://|mailto:)", re.I)
NAMED_RECUR = {"täglich": (1, "d"), "taeglich": (1, "d"), "werktäglich": (1, "wd"), "werktaeglich": (1, "wd"),
               "wöchentlich": (1, "w"), "woechentlich": (1, "w"), "monatlich": (1, "m"), "jährlich": (1, "y"), "jaehrlich": (1, "y")}


def to_iso(s):
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s)
        if not m:
            return None
        d, mo, y = map(int, m.groups())
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


def parse_recur(src):
    t = str(src or "").strip().lower()
    if t in NAMED_RECUR:
        return NAMED_RECUR[t]
    m = re.fullmatch(r"(\d{1,3})\s*([dwmy])", t)
    return (int(m[1]), m[2]) if m and int(m[1]) > 0 else None


def next_due(iso, rule):
    d = date.fromisoformat(iso)
    n, unit = rule
    if unit == "d":
        d += timedelta(days=n)
    elif unit == "w":
        d += timedelta(weeks=n)
    elif unit == "wd":
        d += timedelta(days=1)
        while d.weekday() > 4:
            d += timedelta(days=1)
    else:
        months = d.month - 1 + (n if unit == "m" else 12 * n)
        y, mo = d.year + months // 12, months % 12 + 1
        d = date(y, mo, min(d.day, calendar.monthrange(y, mo)[1]))
    return d.isoformat()


def recur_advance(line, today_iso):
    """Abhaken einer wiederkehrenden Aufgabe: (neue Zeile, neues Datum) oder None."""
    m = TASK.match(line)
    if not m or m[2] != " ":
        return None
    rm = RECUR.search(m[3])
    rule = parse_recur(rm[1]) if rm else None
    dm = re.search(r"(\[d:\s*|📅\s*)(\d{4}-\d{2}-\d{2})(\]?)", line)
    if not rule or not dm or not to_iso(dm[2]):
        return None
    due = next_due(dm[2], rule)
    for _ in range(5000):
        if due > today_iso:
            break
        due = next_due(due, rule)
    return line.replace(dm[0], dm[1] + due + dm[3]), due


def parse_page(content):
    links, tags, tasks, headings, dates, seen = [], [], [], [], [], set()
    originals = content.split("\n")
    for i, ml in enumerate(mask_code(content).split("\n")):
        if not ml.strip():
            continue
        orig = originals[i]
        for m in WIKI.finditer(ml):
            target = m[1].strip()
            if target and not EXTERNAL.match(target):
                links.append({"target": target, "alias": m[2].strip() if m[2] is not None else None, "line": i})
        for m in TDATE.finditer(ml):
            iso = to_iso(m[1])
            if iso and not any(x["line"] == i and x["iso"] == iso for x in dates):
                text = TDATE.sub("", orig)
                text = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?", "", text)
                text = re.sub(r"^#{1,6}\s+", "", text)
                dates.append({"iso": iso, "line": i, "text": re.sub(r"\s{2,}", " ", text).strip()})
        if HEAD.match(ml):
            level = len(HEAD.match(ml)[1])
            headings.append({"level": level, "text": re.sub(r"^#{1,6}\s+", "", orig).rstrip().rstrip("#").rstrip(), "line": i})
        tm = TASK.match(ml)
        om = TASK.match(orig)
        if tm and om:
            text = om[3]
            dm, rm = DUE.search(text), RECUR.search(text)
            fm = FOLDER.search(text)
            tasks.append({"folder": fm[1].strip() if fm else None, "line": i, "done": tm[2] != " ", "text": text, "due": (dm and to_iso(dm[1])) or next((to_iso(x) for x in TDATE.findall(text) if to_iso(x)), None),
                          "recur": rm[1].strip() if rm and parse_recur(rm[1]) else None})
        for_tags = ml
        for pattern in (WIKI, r"\]\([^)]*\)", r"https?://\S+"):
            for_tags = re.sub(pattern, lambda x: " " * len(x[0]), for_tags)
        for m in TAG.finditer(for_tags):
            tag = m[1].rstrip("-/")
            if tag and fold(tag) not in seen:
                seen.add(fold(tag))
                tags.append(tag)
    return {"links": links, "tags": tags, "tasks": tasks, "headings": headings, "dates": dates}


def rewrite_links(content, fn):
    masked, out, last = mask_code(content), [], 0
    for m in WIKI.finditer(masked):
        res = fn(m[1].strip(), m[2])
        if res is None:
            continue
        out += [content[last:m.start()], "[[" + res + "]]"]
        last = m.end()
    return "".join(out) + content[last:] if out else content


class Resolver:
    def __init__(self, ids):
        self.by_key, self.leaves = {}, {}
        for i in ids:
            self.by_key.setdefault(key(i), i)
            self.leaves.setdefault(key(leaf_of(i)), []).append(i)

    def find(self, i):
        return self.by_key.get(key(i))

    def resolve(self, raw, from_id=""):
        t0, _, anchor = str(raw).partition("#")
        t0, anchor, src = t0.strip(), anchor.strip(), from_id or ""

        def hit(i, suggested=None):
            return {"id": i, "suggested": suggested or i, "anchor": anchor}

        if not t0:
            return hit((self.find(src) or src) if src else None, src)
        if t0[0] in ":+":
            sug = sanitize_id((src + ":" if t0[0] == "+" and src else "") + t0[1:])
            return hit(self.find(sug), sug)
        t = sanitize_id(t0)
        parts = src.split(":") if src else []
        for n in range(len(parts) - 1, -1, -1):  # Geschwister, dann die der Vorfahren
            found = self.find(":".join(parts[:n] + [t]))
            if found:
                return hit(found)
        if src and self.find(src + ":" + t):
            return hit(self.find(src + ":" + t))
        if ":" not in t:
            cands = self.leaves.get(key(t), [])
        else:
            cands = [i for k, i in self.by_key.items() if k.endswith(":" + key(t))]
        if cands:
            def common(c):
                cp, s = c.split(":"), 0
                while s < len(cp) and s < len(parts) and key(cp[s]) == key(parts[s]):
                    s += 1
                return s
            return hit(min(cands, key=lambda c: (-common(c), c)))
        parent = parent_of(src)
        return {"id": None, "suggested": parent + ":" + t if parent else t, "anchor": anchor}
