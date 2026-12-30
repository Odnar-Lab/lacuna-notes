"""Gemeinsames Dokumentmodell: Markdown <-> Blöcke, dazu HTML für den Druck (PDF).

Block:  {"t": "h", "level", "c"} | {"t": "p", "c"} | {"t": "list", "ordered", "items": [{"task", "blocks"}]}
        {"t": "code", "text"} | {"t": "quote", "blocks"} | {"t": "hr"} | {"t": "table", "rows"}
Inline: {"text", "b", "i", "s", "code", "href", "color", "bg"} | {"img", "alt"} | {"fn": Kennung} | {"br": True}
Fußnote: {"t": "fn", "id", "c"}. Kennungen mit „k“ am Anfang sind Kommentare.
"""
import html
import re

from . import parse as P

TEMPLATES = "Vorlagen"
FOOT = re.compile(r"^\[\^([\w-]+)\]:\s?(.*)$")

FLAGS = ("b", "i", "s")
LIST = re.compile(r"^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$")
FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
HR = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
TABLE_SEP = re.compile(r"^\s*(?:\|\s*)?:?-+:?\s*(?:\|\s*:?-+:?\s*)*(?:\|\s*)?$")
INLINE = re.compile(
    r"(?P<esc>\\[\\`*_{}\[\]()#+\-.!|>~@<])"
    r"|(?P<code>(?P<tick>`{1,8})(?P<codetext>.{1,4000}?)(?P=tick))"
    r"|(?P<color><span style=\"color:\s*(?P<cval>#[0-9a-fA-F]{6});?\">(?P<ctext>.{0,4000}?)</span>)"
    r"|(?P<mark><mark(?: style=\"background:\s*(?P<mval>#[0-9a-fA-F]{6});?\")?>(?P<mtext>.{0,4000}?)</mark>)"
    r"|(?P<fn>\[\^(?P<fnid>[\w-]+)\])"
    r"|(?P<img>!\[(?P<alt>[^\]]*)\]\((?P<src>(?:[^()\s]|\([^()\s]*\))+)(?:\s+\"[^\"]*\")?\))"
    r"|(?P<wiki>\[\[(?P<target>[^\[\]\n|]+?)(?:\|(?P<label>[^\[\]\n]*?))?\]\])"
    r"|(?P<link>\[(?P<ltext>(?:\\.|[^\[\]\\])*)\]\((?P<href>(?:[^()\s]|\([^()\s]*\))+)(?:\s+\"[^\"]*\")?\))"
    r"|(?P<auto><(?P<url>(?:https?://|mailto:)[^>\s]+)>)"
    r"|(?P<bi>\*\*\*(?=\S)(?P<bitext>.{1,4000}?)(?<=\S)\*\*\*)"
    r"|(?P<bold>(?:\*\*(?=\S)(?P<btext>.{1,4000}?)(?<=\S)\*\*(?!\*))|(?:(?<!\w)__(?=\S)(?P<btext2>.{1,4000}?)(?<=\S)__(?!\w)))"
    r"|(?P<strike>~~(?=\S)(?P<stext>.{1,4000}?)(?<=\S)~~)"
    r"|(?P<em>(?:\*(?=[^\s*])(?P<itext>(?:\\.|\*\*(?:\\.|[^*\\]){1,500}\*\*|[^*\\]){1,4000}?)(?<=[^\s\\])\*(?!\*))|(?:(?<!\w)_(?=[^\s_])(?P<itext2>[^_]{1,4000}?)(?<=\S)_(?!\w)))"
    r"|(?P<br>(?: {2,20}|\\)\n)"
)


def inlines(text, fmt=None):
    fmt, out, last = fmt or {}, [], 0

    def plain(s):
        if s:
            out.append({"text": s.replace("\n", " "), **fmt})

    for m in INLINE.finditer(text):
        plain(text[last:m.start()])
        last = m.end()
        kind = m.lastgroup
        if m["esc"]:
            plain(m["esc"][1])
        elif m["code"]:
            out.append({"text": m["codetext"].strip() or m["codetext"], **fmt, "code": True})
        elif m["color"]:
            out += inlines(m["ctext"], {**fmt, "color": m["cval"].lower()})
        elif m["mark"]:
            out += inlines(m["mtext"], {**fmt, "bg": (m["mval"] or "#ffff00").lower()})
        elif m["fn"]:
            out.append({"fn": m["fnid"]})
        elif m["img"]:
            out.append({"img": m["src"], "alt": m["alt"]})
        elif m["wiki"]:
            target = m["target"].strip()
            label = (m["label"] or "").strip() or target.split("#")[0].lstrip(":+").split(":")[-1] or target
            out.append({"text": label, **fmt, "href": "wiki:" + target})
        elif m["link"]:
            out += inlines(m["ltext"], {**fmt, "href": m["href"]})
        elif m["auto"]:
            out.append({"text": m["url"], **fmt, "href": m["url"]})
        elif m["bi"]:
            out += inlines(m["bitext"], {**fmt, "b": True, "i": True})
        elif m["bold"]:
            out += inlines(m["btext"] or m["btext2"], {**fmt, "b": True})
        elif m["strike"]:
            out += inlines(m["stext"], {**fmt, "s": True})
        elif m["em"]:
            out += inlines(m["itext"] or m["itext2"], {**fmt, "i": True})
        elif kind == "br" or m["br"]:
            out.append({"br": True})
    plain(text[last:])
    return merge(out)


def merge(runs):
    out = []
    for r in runs:
        if out and "text" in r and "text" in out[-1] and {k: v for k, v in r.items() if k != "text"} == {k: v for k, v in out[-1].items() if k != "text"}:
            out[-1] = {**out[-1], "text": out[-1]["text"] + r["text"]}
        else:
            out.append(dict(r))
    return out


def cells(line):
    line = line.strip()
    line = line[1:] if line.startswith("|") else line
    line = line[:-1] if line.endswith("|") and not line.endswith("\\|") else line
    return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", line)]


MAX_DEPTH = 30


def parse(text):
    return _blocks(text.replace("\r\n", "\n").replace("\t", "    ").split("\n"))


def _starts_block(line):
    return bool(FOOT.match(line) or FENCE.match(line) or HR.match(line) or re.match(r"\s{0,3}(#{1,6}\s|>)", line) or LIST.match(line))


def _blocks(lines, depth=0):
    if depth > MAX_DEPTH:
        return [{"t": "p", "c": inlines("\n".join(lines).strip())}]
    out, i, n = [], 0, len(lines)
    while i < n:
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        fence = FENCE.match(line)
        if fence:
            mark, body = fence[1], []
            i += 1
            while i < n and not re.match(r"^\s{0,3}" + re.escape(mark[0]) + "{%d,}\\s*$" % len(mark), lines[i]):
                body.append(lines[i])
                i += 1
            i += 1
            out.append({"t": "code", "text": "\n".join(body)})
            continue
        foot = FOOT.match(line)
        if foot:
            body = [foot[2]]
            i += 1
            while i < n and lines[i].startswith("    ") and lines[i].strip():
                body.append(lines[i][4:])
                i += 1
            out.append({"t": "fn", "id": foot[1], "c": inlines("\n".join(body).rstrip())})
            continue
        head = re.match(r"^\s{0,3}(#{1,6})\s(.*)$", line)
        if head:
            out.append({"t": "h", "level": len(head[1]), "c": inlines(head[2].strip().rstrip("#").rstrip())})
            i += 1
        elif HR.match(line):
            out.append({"t": "hr"})
            i += 1
        elif re.match(r"\s{0,3}>", line):
            body = []
            while i < n and re.match(r"\s{0,3}>", lines[i]):
                body.append(re.sub(r"^\s{0,3}> ?", "", lines[i]))
                i += 1
            out.append({"t": "quote", "blocks": _blocks(body, depth + 1)})
        elif "|" in line and i + 1 < n and "-" in lines[i + 1] and TABLE_SEP.match(lines[i + 1]):
            rows = [cells(line)]
            i += 2
            while i < n and "|" in lines[i] and lines[i].strip():
                rows.append(cells(lines[i]))
                i += 1
            width = len(rows[0])
            out.append({"t": "table", "rows": [[inlines(c) for c in (r + [""] * width)[:width]] for r in rows]})
        elif LIST.match(line):
            i = _list(lines, i, out, depth)
        else:
            body = [line.lstrip()]
            i += 1
            while i < n and lines[i].strip() and not _starts_block(lines[i]):
                body.append(lines[i].lstrip())
                i += 1
            out.append({"t": "p", "c": inlines("\n".join(body).rstrip())})
    return out


def _list(lines, i, out, depth=0):
    first = LIST.match(lines[i])
    base, ordered = len(first[1]), first[2][0].isdigit()
    block = {"t": "list", "ordered": ordered, "items": []}
    n = len(lines)
    while i < n:
        m = LIST.match(lines[i])
        if not m or len(m[1]) != base or m[2][0].isdigit() != ordered or HR.match(lines[i]):
            break
        content, task = m[4], None
        t = re.match(r"\[( |x|X)\](?:\s+|$)(.*)$", content)
        if t:
            task, content = t[1] != " ", t[2]
        indent = base + len(m[2]) + 1
        body = [content]
        i += 1
        while i < n:
            line = lines[i]
            depth = len(line) - len(line.lstrip())
            if not line.strip():
                if i + 1 < n and lines[i + 1].strip() and len(lines[i + 1]) - len(lines[i + 1].lstrip()) > base:
                    body.append("")
                    i += 1
                    continue
                break
            if depth <= base and _starts_block(line):
                break
            body.append(line[min(depth, indent):])
            i += 1
        block["items"].append({"task": task, "blocks": _blocks(body, depth + 1) or [{"t": "p", "c": []}]})
        while i < n and not lines[i].strip() and i + 1 < n and LIST.match(lines[i + 1]):
            i += 1
    out.append(block)
    return i


# ---------------------------------------------------------------- Modell -> Markdown

def escape(s):
    s = re.sub(r"([\\`*\[\]<])", r"\\\1", s)  # „<“ sonst echtes HTML
    s = re.sub(r"(?<!\w)_|_(?!\w)", r"\\_", s)
    return s.replace("~~", "\\~\\~")


def write_inlines(runs, table=False):
    out = []
    runs = merge(runs)
    i = 0
    while i < len(runs):
        r = runs[i]
        if (r.get("color") or r.get("bg")) and "text" in r:
            color, bg, group = r.get("color"), r.get("bg"), []
            while i < len(runs) and "text" in runs[i] and runs[i].get("color") == color and runs[i].get("bg") == bg:
                group.append({k: v for k, v in runs[i].items() if k not in ("color", "bg")})
                i += 1
            inner = write_inlines(group, table)
            if bg:
                inner = f'<mark style="background:{bg}">{inner}</mark>'
            if color:
                inner = f'<span style="color:{color}">{inner}</span>'
            out.append(inner)
            continue
        if r.get("br"):
            out.append("<br>" if table else "\\\n")
        elif "fn" in r:
            out.append(f"[^{r['fn']}]")
        elif "img" in r:
            out.append(f"![{escape(r.get('alt') or '')}]({r['img']})")
        elif r.get("href"):
            href, group = r["href"], []
            while i < len(runs) and runs[i].get("href") == href and "text" in runs[i]:
                group.append({k: v for k, v in runs[i].items() if k != "href"})
                i += 1
            if href.startswith("wiki:"):
                label = "".join(x["text"] for x in group)
                target = href[5:]
                out.append(f"[[{target}]]" if label == target.split(':')[-1] else f"[[{target}|{label}]]")
            else:
                out.append(f"[{write_inlines(group, table)}]({href.replace(' ', '%20')})")
            continue
        else:
            text = r["text"]
            core = text.strip()  # kein Regex: bei vielen Leerzeichen wüchse der Aufwand quadratisch
            start = len(text) - len(text.lstrip())
            lead, tail = text[:start], text[start + len(core):]
            if core:
                if r.get("code"):
                    tick = "``" if "`" in core else "`"
                    core = f"{tick}{core}{tick}"
                else:
                    core = escape(core)
                if r.get("s"):
                    core = f"~~{core}~~"
                if r.get("i"):
                    core = f"*{core}*"
                if r.get("b"):
                    core = f"**{core}**"
            out.append(lead + core + tail)
        i += 1
    text = "".join(out)
    return re.sub(r"(?<!\\)\|", r"\\|", text) if table else text


def _guard(line):
    """Verhindert, dass normaler Text am Zeilenanfang als Überschrift, Liste oder Zitat gelesen wird."""
    line = re.sub(r"^(\s*)([#>]|[-+](?=\s))", r"\1\\\2", line)
    return re.sub(r"^(\s*\d+)([.)])(?=\s)", r"\1\\\2", line)


def write(blocks):
    parts = []
    for b in blocks:
        t = b["t"]
        if t == "h":
            parts.append("#" * b["level"] + " " + write_inlines(b["c"]))
        elif t == "p":
            text = write_inlines(b["c"]).strip()
            if text:
                parts.append("\n".join(_guard(x) for x in text.split("\n")))
        elif t == "fn":
            parts.append(f"[^{b['id']}]: " + write_inlines(b["c"]).strip().replace("\n", "\n    "))
        elif t == "code":
            fence = "```"
            while fence in b["text"]:
                fence += "`"
            parts.append(f"{fence}\n{b['text']}\n{fence}")
        elif t == "hr":
            parts.append("---")
        elif t == "quote":
            parts.append("\n".join(("> " + x).rstrip() for x in write(b["blocks"]).rstrip("\n").split("\n")))
        elif t == "table":
            rows = ["| " + " | ".join(write_inlines(c, True) for c in row) + " |" for row in b["rows"]]
            if rows:
                rows.insert(1, "|" + " --- |" * len(b["rows"][0]))
                parts.append("\n".join(rows))
        elif t == "list":
            items = []
            for n, item in enumerate(b["items"], 1):
                mark = f"{n}. " if b["ordered"] else "- "
                body = ""
                for k, child in enumerate(item["blocks"]):
                    piece = write([child]).rstrip("\n")
                    body += piece if not k else ("\n" if child["t"] == "list" else "\n\n") + piece
                task = "" if item["task"] is None else "[x] " if item["task"] else "[ ] "
                lines = (task + body).split("\n")
                items.append((mark + lines[0]).rstrip() + "".join("\n" + (" " * len(mark) + x).rstrip() for x in lines[1:]))
            parts.append("\n".join(items))
    return "\n\n".join(parts) + "\n" if parts else ""


# ---------------------------------------------------------------- Modell -> HTML (Druck)

def safe_href(href):
    return href if re.match(r"(https?:|mailto:|#)", href, re.I) else None


def html_inlines(runs, image_url):
    out = []
    for r in runs:
        if r.get("br"):
            out.append("<br>")
        elif "fn" in r:
            out.append(f"<sup>{html.escape(r['fn'])}</sup>")
        elif "img" in r:
            url = image_url(r["img"])
            out.append(f'<img src="{html.escape(url)}" alt="{html.escape(r.get("alt") or "")}">' if url else html.escape(f"[Bild: {r.get('alt') or ''}]"))
        else:
            s = html.escape(r["text"])
            for flag, tag in (("code", "code"), ("s", "del"), ("i", "em"), ("b", "strong")):
                if r.get(flag):
                    s = f"<{tag}>{s}</{tag}>"
            if r.get("color") or r.get("bg"):
                style = (f"color:{r['color']};" if r.get("color") else "") + (f"background:{r['bg']};" if r.get("bg") else "")
                s = f'<span data-style="{html.escape(style)}">{s}</span>'
            if r.get("href"):
                href = safe_href(r["href"])
                s = f'<a href="{html.escape(href)}">{s}</a>' if href else f'<span class="wiki">{s}</span>'
            out.append(s)
    return "".join(out)


def to_html(blocks, image_url=lambda src: None, shift=0):
    out = []
    for b in blocks:
        t = b["t"]
        if t == "h":
            level = min(6, b["level"] + shift)
            out.append(f"<h{level}>{html_inlines(b['c'], image_url)}</h{level}>")
        elif t == "p":
            out.append(f"<p>{html_inlines(b['c'], image_url)}</p>")
        elif t == "fn":
            out.append(f'<p class="fn"><sup>{html.escape(b["id"])}</sup> {html_inlines(b["c"], image_url)}</p>')
        elif t == "code":
            out.append(f"<pre><code>{html.escape(b['text'])}</code></pre>")
        elif t == "hr":
            out.append("<hr>")
        elif t == "quote":
            out.append(f"<blockquote>{to_html(b['blocks'], image_url, shift)}</blockquote>")
        elif t == "table":
            rows = ["<tr>" + "".join(f"<{'th' if n == 0 else 'td'}>{html_inlines(c, image_url)}</{'th' if n == 0 else 'td'}>" for c in row) + "</tr>"
                    for n, row in enumerate(b["rows"])]
            out.append("<table>" + "".join(rows) + "</table>")
        elif t == "list":
            tag = "ol" if b["ordered"] else "ul"
            items = []
            for item in b["items"]:
                box = "" if item["task"] is None else ("☒ " if item["task"] else "☐ ")
                body = to_html(item["blocks"], image_url, shift)
                if item["blocks"] and item["blocks"][0]["t"] == "p":
                    body = body.replace("<p>", "", 1).replace("</p>", "", 1)
                items.append(f"<li{' class=task' if box else ''}>{box}{body}</li>")
            out.append(f"<{tag}>{''.join(items)}</{tag}>")
    return "\n".join(out)


def leaf_heading(blocks, name):
    """Führende Überschrift weglassen, wenn sie nur den Seitennamen wiederholt."""
    if blocks and blocks[0]["t"] == "h" and blocks[0]["level"] == 1:
        if "".join(r.get("text", "") for r in blocks[0]["c"]).strip().lower() == name.lower():
            return blocks[1:]
    return blocks


def exported_count(notebook):
    return sum(i != TEMPLATES and not i.startswith(TEMPLATES + ":") for i in notebook.pages)


def export_sections(notebook):
    """Ganzes Notizbuch als Blockliste: Jede Ebene des Seitenbaums wird eine Überschrift."""
    out, used = [], {}

    def walk(nodes, depth):
        for node in nodes:
            page_id, name = node["id"], node["name"]
            if page_id == TEMPLATES:
                continue
            if not node["exists"] and re.fullmatch(r"Journal:\d{4}(:\d{2})?", page_id):
                walk(node["children"], depth)  # Jahr und Monat bekommen keine eigene Überschrift
                continue
            body = []
            if node["exists"]:
                body = leaf_heading(parse(notebook.pages[page_id]["content"]), name)
                day = re.fullmatch(r"Journal:(\d{4}):(\d{2}):(\d{2})", page_id)
                if day:  # „30“ sagt nichts, also die Überschrift der Seite oder das Datum
                    if body and body[0]["t"] == "h" and body[0]["level"] == 1:
                        name, body = "".join(r.get("text", "") for r in body[0]["c"]), body[1:]
                    else:
                        name = f"{day[3]}.{day[2]}.{day[1]}"
            out.append({"t": "h", "level": min(6, depth + 1), "c": [{"text": name}], "page": depth == 0})
            out.extend(_renumber(_shift(body, min(5, depth + 1), page_id), used))
            walk(node["children"], depth + 1)

    walk(notebook.tree(), 0)
    return out


def all_runs(blocks):
    for b in blocks:
        if "c" in b:
            yield b["c"]
        for row in b.get("rows", []):
            yield from row
        yield from all_runs(b.get("blocks", []))
        for item in b.get("items", []):
            yield from all_runs(item["blocks"])


def _renumber(blocks, used):
    """Fußnoten jeder Seite beginnen bei 1; im Gesamtdokument bekommt jede eine eigene Nummer."""
    names = {}

    def new(old):
        if old not in names:
            kind = "k" if old.startswith("k") else ""
            used[kind] = used.get(kind, 0) + 1
            names[old] = f"{kind}{used[kind]}"
        return names[old]

    def walk(bs):
        for b in bs:
            if b["t"] == "fn":
                b["id"] = new(b["id"])
            walk(b.get("blocks", []))
            for item in b.get("items", []):
                walk(item["blocks"])

    for runs in all_runs(blocks):
        for r in runs:
            if "fn" in r:
                r["fn"] = new(r["fn"])
    walk(blocks)
    return blocks


def _shift(blocks, by, page_id):
    """Überschriften einrücken und Bildpfade relativ zum Notizbuch machen."""
    base = P.parent_of(page_id).replace(":", "/")

    def fix(runs):
        for r in runs:
            if "img" in r and not re.match(r"[a-z][a-z0-9+.-]*:", r["img"], re.I):
                r["img"] = (base + "/" if base else "") + r["img"]

    for b in blocks:
        if b["t"] == "h":
            b["level"] = min(6, b["level"] + by)
        if "c" in b:
            fix(b["c"])
        for row in b.get("rows", []):
            for c in row:
                fix(c)
        if b["t"] == "quote":
            _shift(b["blocks"], by, page_id)
        for item in b.get("items", []):
            _shift(item["blocks"], by, page_id)
    return blocks
