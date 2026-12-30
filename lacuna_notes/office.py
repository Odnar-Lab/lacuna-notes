"""Word (.docx) und LibreOffice (.odt) lesen und schreiben, ohne Zusatzpakete."""
import copy
import io
import posixpath
import re
import struct
import zipfile
from xml.etree import ElementTree as ET
from xml.parsers import expat
from xml.sax.saxutils import escape, quoteattr

from . import drawings
from .md import all_runs, merge

MAX_PART, MAX_TOTAL = 30_000_000, 200_000_000
MONO = "Consolas"
BOXES = {"☐": False, "☒": True, "☑": True}


def _xml(s):
    return escape(re.sub(r"[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]", "", s))


def image_info(data):
    """(Endung, Breite, Höhe) aus den Dateikopfdaten oder None."""
    try:
        if data[:4] == b"\x89PNG":
            return ("png", *struct.unpack(">II", data[16:24]))
        if data[:3] == b"GIF":
            return ("gif", *struct.unpack("<HH", data[6:10]))
        if data[:2] == b"\xff\xd8":
            i = 2
            while i < len(data) - 9 and data[i] == 0xFF:
                marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return ("jpg", w, h)
                i += 2 + length
            return ("jpg", 400, 300)
    except struct.error:
        pass
    return None


def _size_cm(w, h, max_cm=15.0):
    width = min(max_cm, w / 96 * 2.54)
    return max(0.1, width), max(0.1, width * h / max(1, w))


def _external(href):
    return bool(re.match(r"(https?:|mailto:)", href, re.I))


def refuse_dtd(data):
    """Prüft mit dem XML-Leser selbst, damit keine andere Zeichenkodierung die Sperre umgeht."""
    def found(*_):
        raise ValueError("Das Dokument enthält eine DTD und wird nicht gelesen.")

    parser = expat.ParserCreate()
    parser.StartDoctypeDeclHandler = found
    try:
        parser.Parse(data, True)
    except expat.ExpatError as e:
        raise ValueError(f"Das Dokument ist beschädigt: {e}")


class Archive:
    """ZIP mit Größenbegrenzung und ohne DTDs (Schutz vor Bomben)."""

    def __init__(self, data):
        try:
            self.zip = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            raise ValueError("Die Datei ist kein gültiges Dokument (kein ZIP-Aufbau).")
        infos = self.zip.infolist()
        if sum(i.file_size for i in infos) > MAX_TOTAL or any(i.file_size > MAX_PART for i in infos):
            raise ValueError("Das Dokument ist entpackt zu groß.")
        self.names = {i.filename for i in infos}

    def read(self, name):
        return self.zip.read(name) if name in self.names else None

    def xml(self, name):
        data = self.read(name)
        if data is None:
            return None
        refuse_dtd(data)
        return ET.fromstring(data)


COMMENT = re.compile(r"^Kommentar(?: von ([^:]{1,80}))?: ")
HEX = re.compile(r"#?([0-9a-fA-F]{6})$")
NO_DRAWING = "Zeichnungen wurden nicht als Bild übernommen (dafür wird LibreOffice gebraucht); ihr Text bleibt erhalten."


def _colour(value):
    m = HEX.match(value or "")
    return "#" + m[1].lower() if m else None


def _split_notes(blocks):
    """Fußnoten-Blöcke herausnehmen: -> (übrige Blöcke, {Kennung: Inline-Folge})."""
    found = {}

    def walk(bs):
        out = []
        for b in bs:
            if b["t"] == "fn":
                found[b["id"]] = b["c"]
                continue
            if b["t"] == "quote":
                b = {**b, "blocks": walk(b["blocks"])}
            elif b["t"] == "list":
                b = {**b, "items": [{**i, "blocks": walk(i["blocks"])} for i in b["items"]]}
            out.append(b)
        return out

    return walk(blocks), found


def _prepare(blocks):
    """Für den Export: unbekannte Verweise bleiben Text, unbenutzte Fußnoten werden Absätze."""
    body, found = _split_notes(blocks)
    used = set()

    def fix(bs):
        for runs in all_runs(bs):
            for i, r in enumerate(runs):
                if "fn" in r:
                    if r["fn"] in found:
                        used.add(r["fn"])
                    else:
                        runs[i] = {"text": f"[^{r['fn']}]"}

    body = copy.deepcopy(body)
    fix(body)
    body += [{"t": "p", "c": [{"text": f"[{k}] "}] + v} for k, v in found.items() if k not in used]
    return body, found


def _note_text(runs):
    """Fußnoten und Kommentare bestehen beim Export aus Text; Linkziele stehen dahinter."""
    out = []
    for r in runs:
        if "text" in r:
            href = r.get("href")
            extra = f" ({href})" if href and _external(href) and href != r["text"] else ""
            out.append({**{k: v for k, v in r.items() if k != "href"}, "text": r["text"] + extra})
        elif r.get("br"):
            out.append(r)
    return out


def _comment(runs):
    """„Kommentar von X: …“ -> (X, Inhalt)."""
    if runs and "text" in runs[0]:
        m = COMMENT.match(runs[0]["text"])
        if m:
            return m[1] or "", [{**runs[0], "text": runs[0]["text"][m.end():]}] + runs[1:]
    return "", runs


def _finish_drawings(blocks, images, jobs, notes):
    """Zeichnungen rendern; was nicht geht, wird durch seinen Text ersetzt."""
    if not jobs:
        return
    keys = list(jobs)
    results = drawings.render([jobs[k][0] for k in keys])
    missing = {}
    for key, png in zip(keys, results):
        if png:
            images[key] = png
        else:
            missing[key] = jobs[key][1]
    if missing:
        notes.add(NO_DRAWING)
        for runs in all_runs(blocks):
            for i, r in enumerate(runs):
                if r.get("img") in missing:
                    runs[i] = {"text": f"[Zeichnung: {missing[r['img']]}]" if missing[r["img"]] else "[Zeichnung]", "i": True}


def _group(flat):
    """Flache Absatzfolge -> Blöcke: Listen nach Ebene verschachteln, Code und Zitate zusammenfassen."""
    out, stack = [], []  # stack: (Ebene, Listenblock)
    for b in flat:
        if b["t"] == "li":
            level, ordered = b["level"], b["ordered"]
            while stack and (stack[-1][0] > level or (stack[-1][0] == level and stack[-1][1]["ordered"] != ordered)):
                stack.pop()
            if not stack or stack[-1][0] < level:
                block = {"t": "list", "ordered": ordered, "items": []}
                (stack[-1][1]["items"][-1]["blocks"] if stack else out).append(block)
                stack.append((level, block))
            runs, task = b["c"], None
            if runs and "text" in runs[0] and runs[0]["text"][:1] in BOXES:
                task = BOXES[runs[0]["text"][0]]
                runs = [{**runs[0], "text": runs[0]["text"][1:].lstrip()}] + runs[1:]
                runs = [r for r in runs if r.get("text", True) != ""]
            stack[-1][1]["items"].append({"task": task, "blocks": [{"t": "p", "c": runs}]})
            continue
        stack = []
        prev = out[-1] if out else None
        if b["t"] == "codeline":
            if prev and prev["t"] == "code":
                prev["text"] += "\n" + b["text"]
            else:
                out.append({"t": "code", "text": b["text"]})
        elif b["t"] == "quoteline":
            if prev and prev["t"] == "quote":
                prev["blocks"].append({"t": "p", "c": b["c"]})
            else:
                out.append({"t": "quote", "blocks": [{"t": "p", "c": b["c"]}]})
        else:
            out.append(b)
    return out


def _style_level(style):
    """„List Bullet 2“ oder „Aufzählungszeichen 2“ sind eingerückt, auch wenn die Listenebene 0 ist."""
    m = re.match(r"(?:list bullet|list number|aufzählungszeichen|listennummer) ?([2-5])$", style.lower().replace("_20_", " "))
    return int(m[1]) - 1 if m else 0


def _plain_header(rows):
    """Die Kopfzeile ist ohnehin fett. Ist sie im Dokument ganz fett, braucht sie kein ** im Text."""
    text = [r for cell in rows[0] for r in cell if r.get("text", "").strip()]
    if text and all(r.get("b") for r in text):
        rows[0] = [[{k: v for k, v in r.items() if k != "b"} for r in cell] for cell in rows[0]]
    return rows


def _paragraph(style, runs):
    """Absatz anhand des Formatvorlagennamens einordnen."""
    name = style.lower().replace("_20_", " ")
    m = re.match(r"(?:heading|überschrift|berschrift)\s*(\d)", name)
    text = "".join(r.get("text", "") for r in runs)
    if m:
        return {"t": "h", "level": min(6, int(m[1])), "c": runs}
    if name in ("title", "titel"):
        return {"t": "h", "level": 1, "c": runs}
    if "code" in name or "preformatted" in name or "vorformatiert" in name:
        return {"t": "codeline", "text": "".join(r.get("text", "\n" if r.get("br") else "") for r in runs)}
    if name in ("quote", "quotations", "zitat", "intense quote", "intensives zitat", "blockzitat", "block quotation"):
        return {"t": "quoteline", "c": runs}
    if "horizontal" in name and not text.strip():
        return {"t": "hr"}
    if not text.strip() and not any("img" in r for r in runs):
        return None
    return {"t": "p", "c": runs}


# ================================================================ DOCX

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def _on(el, tag):
    x = el.find(W + tag) if el is not None else None
    return x is not None and x.get(W + "val") not in ("0", "false", "none")


MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
HIGHLIGHT = {"yellow": "#ffff00", "green": "#00ff00", "cyan": "#00ffff", "magenta": "#ff00ff", "blue": "#0000ff", "red": "#ff0000",
             "darkBlue": "#000080", "darkCyan": "#008080", "darkGreen": "#008000", "darkMagenta": "#800080", "darkRed": "#800000",
             "darkYellow": "#808000", "darkGray": "#808080", "lightGray": "#c0c0c0"}


def read_docx(data):
    """-> (Blöcke, {Bildschlüssel: Bytes}, Hinweise)"""
    z = Archive(data)
    doc = z.xml("word/document.xml")
    if doc is None:
        raise ValueError("Keine Word-Datei.")
    rels, images, notes = {}, {}, set()
    rx = z.xml("word/_rels/document.xml.rels")
    for r in rx if rx is not None else []:
        rels[r.get("Id")] = (r.get("Target"), r.get("TargetMode"))
    styles, style_num = {}, {}
    sx = z.xml("word/styles.xml")
    for s in sx.findall(W + "style") if sx is not None else []:
        name = s.find(W + "name")
        styles[s.get(W + "styleId")] = name.get(W + "val") if name is not None else s.get(W + "styleId")
        num = s.find(f"{W}pPr/{W}numPr")
        if num is not None:
            style_num[s.get(W + "styleId")] = num
    formats = {}
    nx = z.xml("word/numbering.xml")
    if nx is not None:
        abstract = {}
        for a in nx.findall(W + "abstractNum"):
            abstract[a.get(W + "abstractNumId")] = {
                lvl.get(W + "ilvl"): getattr(lvl.find(W + "numFmt"), "get", lambda *_: "bullet")(W + "val") for lvl in a.findall(W + "lvl")}
        for n in nx.findall(W + "num"):
            ref = n.find(W + "abstractNumId")
            formats[n.get(W + "numId")] = abstract.get(ref.get(W + "val") if ref is not None else None, {})

    fns, jobs, boxes, shapes_here = [], {}, [], []
    theme, style_xml = z.read("word/theme/theme1.xml"), z.read("word/styles.xml")

    def note_part(part, tag):
        root = z.xml(f"word/{part}.xml")
        out = {}
        for n in root.findall(W + tag) if root is not None else []:
            if n.get(W + "type") in (None, "normal"):
                out[n.get(W + "id")] = (n.findall(f".//{W}p"), n.get(W + "author", ""))
        return out

    parts = {"footnoteReference": note_part("footnotes", "footnote"), "endnoteReference": note_part("endnotes", "endnote"),
             "commentReference": note_part("comments", "comment")}
    counts = {"": 0, "k": 0}

    def add_note(ref, wid):
        paragraphs, author = parts[ref].get(wid, ([], ""))
        runs = []
        for p in paragraphs:
            got = [{k: v for k, v in r.items() if k != "href"} for r in runs_of(p)]
            if got:
                runs += ([{"br": True}] if runs else []) + got
        if runs and "text" in runs[0]:
            runs[0]["text"] = runs[0]["text"].lstrip()
        kind = "k" if ref == "commentReference" else ""
        if kind:
            runs.insert(0, {"text": f"Kommentar von {author.replace(':', ' ')}: " if author else "Kommentar: "})
        counts[kind] += 1
        ident = f"{kind}{counts[kind]}"
        fns.append({"t": "fn", "id": ident, "c": merge(runs)})
        return ident

    def colours(rpr, fmt):
        if rpr is None or fmt.get("code"):
            return
        high = rpr.find(W + "highlight")
        shade = rpr.find(W + "shd")
        bg = HIGHLIGHT.get(high.get(W + "val")) if high is not None else None
        if not bg and shade is not None:
            bg = _colour(shade.get(W + "fill"))
            bg = None if bg == "#ffffff" else bg
        colour = rpr.find(W + "color")
        fg = _colour(colour.get(W + "val")) if colour is not None else None
        if bg:
            fmt["bg"] = bg
        if fg and fg != "#000000" and not fmt.get("href") and (fg != "#ffffff" or bg):
            fmt["color"] = fg

    def text_box(content):
        for p in content.iter(W + "p"):
            runs = runs_of(p)
            if runs:
                boxes.append({"t": "quoteline", "c": runs})

    def graphic(x, out):
        """Bild, Textfeld oder Zeichnung."""
        shapes = [e for e in x.iter() if e.tag.endswith("}wsp")]
        blips = list(x.iter(A + "blip"))
        contents = list(x.iter(W + "txbxContent"))
        alt = next((e.get("descr", "") for e in x.iter() if e.tag.endswith("}docPr")), "")
        alt = " ".join(re.sub(r"[\[\]]", "", alt).split())  # Zeilenumbrüche und Klammern brechen das Markdown
        if blips and not shapes:
            for blip in blips:
                target = rels.get(blip.get(R + "embed"), (None, None))[0]
                if not target:
                    continue
                part = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "word/" + target)
                blob = z.read(part)
                if blob:
                    key = f"doc-image-{len(images)}.{part.rsplit('.', 1)[-1]}"
                    images[key] = blob
                    out.append({"img": key, "alt": alt})
            return
        plain = len(shapes) == 1 and any(e.tag.endswith("}cNvSpPr") and e.get("txBox") == "1" for e in x.iter())
        old_box = x.tag == W + "pict" and contents
        if contents and (plain or old_box):
            for c in contents:
                text_box(c)
            return
        if any(e.tag.endswith(("}chart", "}relIds")) for e in x.iter()):
            notes.add("Diagramme und SmartArt werden nicht übernommen.")
            return
        words = " ".join(t.text or "" for c in contents for t in c.iter(W + "t")).strip()
        shapes_here.append((x, re.sub(r"[\[\]]", "", words), alt))

    def flush(out):
        """Die bis hier gesammelten Formen eines Absatzes werden zusammen ein Bild."""
        if not shapes_here:
            return
        words = " ".join(w for _, w, _ in shapes_here if w)
        alt = next((a for _, _, a in shapes_here if a), "")
        job = drawings.docx_job([x for x, _, _ in shapes_here if x.tag == W + "drawing"], theme, style_xml)
        shapes_here.clear()
        if job:
            key = f"doc-drawing-{len(jobs)}.png"
            jobs[key] = (job, words)
            out.append({"img": key, "alt": alt or (f"Zeichnung: {words}" if words else "Zeichnung")})
        else:
            notes.add(NO_DRAWING)
            out.append({"text": f"[Zeichnung: {words}]" if words else "[Zeichnung]", "i": True})

    def piece(x, fmt, out):
        if x.tag == W + "t" and x.text:
            out.append({"text": x.text, **fmt})
        elif x.tag == W + "tab":
            out.append({"text": " ", **fmt})
        elif x.tag in (W + "br", W + "cr"):
            if x.get(W + "type") != "page":
                out.append({"br": True})
        elif x.tag == W + "sym":
            out.append({"text": "☐", **fmt})
        elif x.tag[len(W):] in parts and x.tag.startswith(W):
            out.append({"fn": add_note(x.tag[len(W):], x.get(W + "id"))})
        elif x.tag in (W + "drawing", W + "pict"):
            graphic(x, out)
        elif x.tag == MC + "AlternateContent":
            choice = x.find(MC + "Choice")
            choice = choice if choice is not None else x.find(MC + "Fallback")
            for inner in choice if choice is not None else []:
                piece(inner, fmt, out)

    def runs_of(el, href=None):
        out = []
        for child in el:
            tag = child.tag
            if tag == W + "hyperlink":
                target = rels.get(child.get(R + "id"), (None, None))
                anchor = child.get(W + "anchor")
                out += runs_of(child, target[0] if target[1] == "External" else ("#" + anchor if anchor else None))
            elif tag in (W + "ins", W + "smartTag", W + "sdt", W + "sdtContent", W + "fldSimple"):
                out += runs_of(child, href)
            elif tag == W + "r":
                rpr = child.find(W + "rPr")
                fmt = {k: True for k, t in (("b", "b"), ("i", "i"), ("s", "strike")) if _on(rpr, t)}
                fonts = rpr.find(W + "rFonts") if rpr is not None else None
                if fonts is not None and re.search("consolas|courier|mono", fonts.get(W + "ascii", ""), re.I):
                    fmt["code"] = True
                if href:
                    fmt["href"] = href
                colours(rpr, fmt)
                for x in child:
                    piece(x, fmt, out)
        return merge(out)

    def para(p):
        ppr = p.find(W + "pPr")
        style_el = ppr.find(W + "pStyle") if ppr is not None else None
        style_id = style_el.get(W + "val") if style_el is not None else ""
        style = styles.get(style_id, style_id)
        runs = runs_of(p)
        flush(runs)
        num = ppr.find(W + "numPr") if ppr is not None else None
        num = num if num is not None else style_num.get(style_id)
        outline = ppr.find(W + "outlineLvl") if ppr is not None else None
        if not re.match("(heading|title|überschrift)", style, re.I):
            if num is not None and runs:
                nid = num.find(W + "numId")
                lvl = num.find(W + "ilvl")
                nid = nid.get(W + "val") if nid is not None else "0"
                lvl = lvl.get(W + "val") if lvl is not None else "0"
                if nid != "0":
                    return {"t": "li", "level": max(int(lvl), _style_level(style)), "ordered": formats.get(nid, {}).get(lvl, "bullet") != "bullet", "c": runs}
            if outline is not None and int(outline.get(W + "val", "9")) < 6 and runs:
                return {"t": "h", "level": int(outline.get(W + "val")) + 1, "c": runs}
        if ppr is not None and ppr.find(f"{W}pBdr/{W}bottom") is not None and not runs:
            return {"t": "hr"}
        return _paragraph(style, runs)

    def body(el):
        flat = []
        for child in el:
            if child.tag == W + "p":
                b = para(child)
                if b:
                    flat.append(b)
                flat += boxes
                boxes.clear()
            elif child.tag == W + "tbl":
                rows = []
                for tr in child.findall(W + "tr"):
                    row = []
                    for tc in tr.findall(W + "tc"):
                        runs = []
                        for p in tc.iter(W + "p"):
                            got = runs_of(p)
                            flush(got)
                            if got:
                                runs += ([{"br": True}] if runs else []) + got
                        row.append(runs)
                    rows.append(row)
                if rows:
                    width = max(map(len, rows))
                    flat.append({"t": "table", "rows": _plain_header([r + [[]] * (width - len(r)) for r in rows])})
                flat += boxes
                boxes.clear()
            elif child.tag in (W + "sdt", W + "sdtContent", W + "ins"):
                flat += body(child)
        return flat

    blocks = _group(body(doc.find(W + "body"))) + fns
    _finish_drawings(blocks, images, jobs, notes)
    return blocks, images, sorted(notes)


def write_docx(blocks, title="", load=lambda src: None):
    rels, media, numbering = [], {}, []
    blocks, definitions = _prepare(blocks)
    footnotes, comments = [], []

    def rel(kind, target, external=False):
        rid = f"rId{len(rels) + 10}"
        mode = ' TargetMode="External"' if external else ""
        rels.append(f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target={quoteattr(target)}{mode}/>')
        return rid

    def run(text, r, extra=""):
        props = ""
        if r.get("code"):
            props += f'<w:rFonts w:ascii="{MONO}" w:hAnsi="{MONO}" w:cs="{MONO}"/>'
        props += "<w:b/>" if r.get("b") else ""
        props += "<w:i/>" if r.get("i") else ""
        props += "<w:strike/>" if r.get("s") else ""
        if r.get("color"):
            props += f'<w:color w:val="{r["color"][1:]}"/>'
            extra = re.sub(r"<w:color [^>]*/>", "", extra)
        if r.get("bg"):
            props += f'<w:shd w:val="clear" w:color="auto" w:fill="{r["bg"][1:]}"/>'
        props += extra
        return f'<w:r>{"<w:rPr>" + props + "</w:rPr>" if props else ""}<w:t xml:space="preserve">{_xml(text)}</w:t></w:r>'

    def drawing(src, alt):
        data = load(src)
        info = data and image_info(data)
        if not info:
            return run(f"[Bild: {alt or src}]", {"i": True})
        name = f"image{len(media) + 1}.{info[0]}"
        media[name] = data
        rid = rel("image", "media/" + name)
        cx, cy = (int(v * 360000) for v in _size_cm(info[1], info[2]))
        n = len(media)
        return (f'<w:r><w:drawing><wp:inline><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{n}" name="Bild {n}" descr={quoteattr(alt or "")}/>'
                f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="{name}"/><pic:cNvPicPr/></pic:nvPicPr>'
                f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
                f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')

    def reference(ident):
        runs = _note_text(definitions[ident])
        if ident.startswith("k"):
            author, runs = _comment(runs)
            comments.append(f'<w:comment w:id="{len(comments)}" w:author={quoteattr(author or "Lacuna Notes")}>{p(inline(runs))}</w:comment>')
            return f'<w:r><w:commentReference w:id="{len(comments) - 1}"/></w:r>'
        wid = len(footnotes) + 1
        sup = '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>'
        footnotes.append(f'<w:footnote w:id="{wid}">{p(f"<w:r>{sup}<w:footnoteRef/></w:r>" + run(" ", {}) + inline(runs))}</w:footnote>')
        return f'<w:r>{sup}<w:footnoteReference w:id="{wid}"/></w:r>'

    def inline(runs):
        out = []
        for r in runs:
            if r.get("br"):
                out.append("<w:r><w:br/></w:r>")
            elif "fn" in r:
                out.append(reference(r["fn"]) if r["fn"] in definitions else run(f"[^{r['fn']}]", {}))
            elif "img" in r:
                out.append(drawing(r["img"], r.get("alt")))
            elif r.get("href") and _external(r["href"]):
                rid = rel("hyperlink", r["href"], True)
                out.append(f'<w:hyperlink r:id="{rid}">{run(r["text"], r, "<w:color w:val=\"1155CC\"/><w:u w:val=\"single\"/>")}</w:hyperlink>')
            else:
                out.append(run(r["text"], r))
        return "".join(out)

    def p(content, style=None, extra=""):
        props = (f'<w:pStyle w:val="{style}"/>' if style else "") + extra
        return f'<w:p>{"<w:pPr>" + props + "</w:pPr>" if props else ""}{content}</w:p>'

    def walk(bs, style=None, level=0):
        out = []
        for b in bs:
            t = b["t"]
            if t == "h":
                brk = "<w:pageBreakBefore/>" if b.get("page") and out else ""
                out.append(p(inline(b["c"]), f"Heading{b['level']}", brk))
            elif t == "p":
                out.append(p(inline(b["c"]), style))
            elif t == "code":
                out += [p(run(line, {}), "Code") for line in b["text"].split("\n")]
            elif t == "quote":
                out += walk(b["blocks"], "Quote", level)
            elif t == "hr":
                out.append(p("", "HorizontalLine"))
            elif t == "table":
                width = 9000 // max(1, len(b["rows"][0]))
                grid = "".join(f'<w:gridCol w:w="{width}"/>' for _ in b["rows"][0])
                rows = "".join(
                    "<w:tr>" + ("<w:trPr><w:tblHeader/></w:trPr>" if n == 0 else "") + "".join(
                        f'<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/></w:tcPr>{p(inline([{**r, "b": True} if n == 0 and "text" in r else r for r in c]))}</w:tc>' for c in row) + "</w:tr>"
                    for n, row in enumerate(b["rows"]))
                out.append(f'<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>')
                out.append(p(""))
            elif t == "list":
                numbering.append(b["ordered"])
                num = len(numbering)
                for item in b["items"]:
                    first = True
                    for child in item["blocks"]:
                        if child["t"] == "list":
                            out += walk([child], style, level + 1)
                        elif child["t"] == "p" and first:
                            box = [] if item["task"] is None else [{"text": "☒ " if item["task"] else "☐ "}]
                            out.append(p(inline(box + child["c"]), "ListParagraph", f'<w:numPr><w:ilvl w:val="{min(level, 8)}"/><w:numId w:val="{num}"/></w:numPr>'))
                            first = False
                        else:
                            out += walk([child], style, level + 1)
        return out

    content = "".join(walk(blocks)) or p("")
    ns = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
          'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
          'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
    head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    document = (f'{head}<w:document {ns}><w:body>{content}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
                '<w:pgMar w:top="1417" w:right="1134" w:bottom="1134" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>')

    def style(sid, name, rpr="", ppr="", based="Normal"):
        return (f'<w:style w:type="paragraph" w:styleId="{sid}"><w:name w:val="{name}"/><w:basedOn w:val="{based}"/><w:next w:val="Normal"/><w:qFormat/>'
                f'<w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>')

    styles = [f'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>']
    for n, size in enumerate((36, 30, 26, 24, 22, 22), 1):
        styles.append(style(f"Heading{n}", f"heading {n}", f'<w:b/><w:sz w:val="{size}"/>', f'<w:keepNext/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="{n - 1}"/>'))
    styles.append(style("Code", "Code", f'<w:rFonts w:ascii="{MONO}" w:hAnsi="{MONO}"/><w:sz w:val="19"/>', '<w:shd w:val="clear" w:color="auto" w:fill="F1F3F6"/><w:spacing w:after="0"/>'))
    styles.append(style("Quote", "Quote", "<w:i/>", '<w:ind w:left="567"/>'))
    styles.append(style("HorizontalLine", "Horizontal Line", "", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A0A6B4"/></w:pBdr>'))
    styles.append(style("ListParagraph", "List Paragraph", "", '<w:spacing w:after="40"/>'))
    border = "".join(f'<w:{s} w:val="single" w:sz="4" w:color="A0A6B4"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV"))
    styles_xml = (f'{head}<w:styles {ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>'
                  f'<w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>{"".join(styles)}'
                  f'<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>{border}</w:tblBorders></w:tblPr></w:style></w:styles>')
    abstracts, nums = [], []
    for kind, ordered in ((0, False), (1, True)):
        levels = "".join(
            f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{"decimal" if ordered else "bullet"}"/><w:lvlText w:val="{f"%{i + 1}." if ordered else "•◦▪"[i % 3]}"/>'
            f'<w:pPr><w:ind w:left="{720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>' for i in range(9))
        abstracts.append(f'<w:abstractNum w:abstractNumId="{kind}">{levels}</w:abstractNum>')
    for n, ordered in enumerate(numbering, 1):
        nums.append(f'<w:num w:numId="{n}"><w:abstractNumId w:val="{int(ordered)}"/>'
                    + ('<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>' if ordered else "") + "</w:num>")
    numbering_xml = f'{head}<w:numbering {ns}>{"".join(abstracts)}{"".join(nums)}</w:numbering>'
    rel("styles", "styles.xml")
    rel("numbering", "numbering.xml")
    types = "".join(f'<Default Extension="{e}" ContentType="{t}"/>' for e, t in (
        ("rels", "application/vnd.openxmlformats-package.relationships+xml"), ("xml", "application/xml"),
        ("png", "image/png"), ("jpg", "image/jpeg"), ("gif", "image/gif")))
    wm = "application/vnd.openxmlformats-officedocument.wordprocessingml."
    extra_parts = {}
    if footnotes:
        separators = "".join(f'<w:footnote w:type="{kind}" w:id="{wid}"><w:p><w:r><w:{kind}/></w:r></w:p></w:footnote>'
                             for wid, kind in ((-1, "separator"), (0, "continuationSeparator")))
        extra_parts["footnotes"] = f'{head}<w:footnotes {ns}>{separators}{"".join(footnotes)}</w:footnotes>'
    if comments:
        extra_parts["comments"] = f'{head}<w:comments {ns}>{"".join(comments)}</w:comments>'
    for part in extra_parts:
        rel(part, part + ".xml")
        types += f'<Override PartName="/word/{part}.xml" ContentType="{wm}{part}+xml"/>'
    for part, kind in (("document", "document.main"), ("styles", "styles"), ("numbering", "numbering")):
        types += f'<Override PartName="/word/{part}.xml" ContentType="{wm}{kind}+xml"/>'
    types += '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    root_rels = (f'{head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                 '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
    core = (f'{head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<dc:title>{_xml(title)}</dc:title><dc:creator>Lacuna Notes</dc:creator></cp:coreProperties>')
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", f'{head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{types}</Types>')
        z.writestr("_rels/.rels", root_rels)
        z.writestr("docProps/core.xml", core)
        z.writestr("word/document.xml", document)
        z.writestr("word/styles.xml", styles_xml)
        z.writestr("word/numbering.xml", numbering_xml)
        for part, xml in extra_parts.items():
            z.writestr(f"word/{part}.xml", xml)
        z.writestr("word/_rels/document.xml.rels", f'{head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{"".join(rels)}</Relationships>')
        for name, data in media.items():
            z.writestr("word/media/" + name, data)
    return out.getvalue()


# ================================================================ ODT

NS = {k: f"urn:oasis:names:tc:opendocument:xmlns:{v}:1.0" for k, v in (
    ("office", "office"), ("text", "text"), ("table", "table"), ("style", "style"), ("draw", "drawing"),
    ("fo", "xsl-fo-compatible"), ("svg", "svg-compatible"), ("manifest", "manifest"))}
NS["xlink"] = "http://www.w3.org/1999/xlink"


def q(name):
    prefix, local = name.split(":")
    return "{%s}%s" % (NS[prefix], local)


def read_odt(data):
    z = Archive(data)
    content = z.xml("content.xml")
    if content is None:
        raise ValueError("Keine LibreOffice-Textdatei.")
    styles, lists, images, notes = {}, {}, {}, set()
    fns, jobs, boxes, counts = [], {}, [], {"": 0, "k": 0}
    style_doc = z.xml("styles.xml")
    auto_el = content.find(q("office:automatic-styles"))
    named_el = style_doc.find(q("office:styles")) if style_doc is not None else None
    automatic = list(auto_el) if auto_el is not None else []
    named = list(named_el) if named_el is not None else []
    for root in (style_doc, content):
        if root is None:
            continue
        for s in root.iter(q("style:style")):
            props = s.find(q("style:text-properties"))
            fmt = {}
            if props is not None:
                if props.get(q("fo:font-weight")) is not None:
                    fmt["b"] = props.get(q("fo:font-weight")) not in ("normal", "400")
                if props.get(q("fo:font-style")) is not None:
                    fmt["i"] = props.get(q("fo:font-style")) != "normal"
                if props.get(q("style:text-line-through-style")) is not None:
                    fmt["s"] = props.get(q("style:text-line-through-style")) != "none"
                font = props.get(q("style:font-name")) or props.get(q("fo:font-family"))
                if font:
                    fmt["code"] = bool(re.search("consolas|courier|mono", font, re.I))
                if re.fullmatch(r"[PT]\d+", s.get(q("style:name"), "")):  # Farben nur, wenn direkt formatiert
                    fg, bg = _colour(props.get(q("fo:color"))), _colour(props.get(q("fo:background-color")))
                    if bg and bg != "#ffffff":
                        fmt["bg"] = bg
                    if fg and fg != "#000000" and (fg != "#ffffff" or bg):
                        fmt["color"] = fg
            styles[s.get(q("style:name"))] = (s.get(q("style:parent-style-name")), s.get(q("style:display-name")), fmt)
        for ls in root.iter(q("text:list-style")):
            lists[ls.get(q("style:name"))] = {int(x.get(q("text:level"), "1")): x.tag == q("text:list-level-style-number") for x in ls}

    def chain(name):
        seen = []
        while name in styles and name not in seen:
            seen.append(name)
            name = styles[name][0]
        return seen, name

    def style_name(name):
        """Name der ersten benannten Vorlage in der Vererbung (automatische heißen P1, T2 …)."""
        seen, last = chain(name)
        for n in seen:
            if not re.fullmatch(r"[PT]\d+", n):
                return n
        return last or ""

    def formatting(name):
        fmt = {}
        for n in reversed(chain(name)[0]):
            fmt.update(styles[n][2])
        return {k: v for k, v in fmt.items() if v}

    def colour_of(name):
        return {k: v for k, v in formatting(name).items() if k in ("color", "bg")}

    def add_note(kind, paragraphs, author=""):
        runs = []
        for p in paragraphs:
            got = [{k: v for k, v in r.items() if k != "href"} for r in runs_of(p, {})]
            if got:
                runs += ([{"br": True}] if runs else []) + got
        if runs and "text" in runs[0]:
            runs[0]["text"] = runs[0]["text"].lstrip()
        if kind:
            runs.insert(0, {"text": f"Kommentar von {author.replace(':', ' ')}: " if author else "Kommentar: "})
        counts[kind] += 1
        fns.append({"t": "fn", "id": f"{kind}{counts[kind]}", "c": merge(runs)})
        return fns[-1]["id"]

    def text_box(box):
        for p in box.iter(q("text:p")):
            runs = runs_of(p, {})
            if runs:
                boxes.append({"t": "quoteline", "c": runs})

    def is_drawing(x):
        return x.tag.startswith("{%s}" % NS["draw"]) and x.tag not in (q("draw:frame"), q("draw:a"))

    def drawing(shapes, out):
        words = " ".join("".join(p.itertext()).strip() for x in shapes for p in x.iter(q("text:p"))).strip()
        words = re.sub(r"[\[\]]", "", words)
        job = drawings.odt_job(shapes, automatic, named)
        if job:
            key = f"doc-drawing-{len(jobs)}.png"
            jobs[key] = (job, words)
            out.append({"img": key, "alt": f"Zeichnung: {words}" if words else "Zeichnung"})
        else:
            notes.add(NO_DRAWING)
            out.append({"text": f"[Zeichnung: {words}]" if words else "[Zeichnung]", "i": True})

    def runs_of(el, fmt):
        out, shapes = [], []

        def add(text):
            if text:
                out.append({"text": re.sub(r"[ \t\r\n]+", " ", text), **fmt})

        add(el.text)
        for x in el:
            tag = x.tag
            if tag == q("text:span"):
                name = x.get(q("text:style-name"), "")
                out += runs_of(x, {**fmt, **formatting(name), **({"code": True} if "Source" in style_name(name) else {})})
            elif tag == q("text:a"):
                out += runs_of(x, {**fmt, "href": x.get(q("xlink:href"), "")})
            elif tag == q("text:s"):
                out.append({"text": " " * min(100, int(x.get(q("text:c"), "1"))), **fmt})
            elif tag == q("text:tab"):
                out.append({"text": " ", **fmt})
            elif tag == q("text:line-break"):
                out.append({"br": True})
            elif tag == q("text:note"):
                body_el = x.find(q("text:note-body"))
                out.append({"fn": add_note("", body_el.findall(f".//{q('text:p')}") if body_el is not None else [])})
            elif tag == q("office:annotation"):
                author = x.findtext("{http://purl.org/dc/elements/1.1/}creator", "")
                out.append({"fn": add_note("k", x.findall(f".//{q('text:p')}"), author)})
            elif tag == q("office:annotation-end"):
                pass
            elif tag == q("draw:frame") and x.find(q("draw:text-box")) is not None and x.find(q("draw:image")) is None:
                text_box(x.find(q("draw:text-box")))
            elif is_drawing(x):
                shapes.append(x)
            elif tag == q("draw:frame"):
                image = x.find(q("draw:image"))
                part = posixpath.normpath(image.get(q("xlink:href"), "")) if image is not None else ""
                blob = z.read(part) if part else None
                if blob:
                    key = f"doc-image-{len(images)}.{part.rsplit('.', 1)[-1]}"
                    images[key] = blob
                    alt = x.find(q("svg:desc"))
                    out.append({"img": key, "alt": (alt.text or "") if alt is not None else ""})
                else:
                    notes.add("Eingebettete Objekte und verknüpfte Bilder werden nicht übernommen.")
            else:
                out += runs_of(x, fmt)
            add(x.tail)
        if shapes:  # alle Formen eines Absatzes ergeben zusammen ein Bild
            drawing(shapes, out)
        return merge(out)

    def para(p):
        name = p.get(q("text:style-name"), "")
        runs = runs_of(p, {})
        if p.tag == q("text:h"):
            return {"t": "h", "level": min(6, int(p.get(q("text:outline-level"), "1"))), "c": runs} if runs else None
        paint = colour_of(name)
        if paint:  # ganzer Absatz direkt eingefärbt
            runs = merge([{**paint, **r} if "text" in r else r for r in runs])
        kind = style_name(name)
        if runs and "text" in runs[0]:
            runs[0]["text"] = runs[0]["text"].lstrip() if "code" not in kind.lower() and "Preformatted" not in kind else runs[0]["text"]
        return _paragraph(kind, runs)

    def walk(el, level=0, list_style=None):
        flat, loose = [], []
        for x in el:
            flat += boxes
            boxes.clear()
            if x.tag == q("draw:frame") or is_drawing(x):  # an der Seite verankert, ohne Absatz
                if x.find(q("draw:text-box")) is not None:
                    text_box(x.find(q("draw:text-box")))
                elif is_drawing(x):
                    loose.append(x)
                else:
                    wrapper = ET.Element(q("text:p"))
                    wrapper.append(x)
                    flat.append({"t": "p", "c": runs_of(wrapper, {})})
            elif x.tag in (q("text:p"), q("text:h")):
                b = para(x)
                if b:
                    flat.append(b)
            elif x.tag == q("text:list"):
                name = x.get(q("text:style-name")) or list_style
                for item in x:
                    first = True
                    for child in item:
                        if child.tag in (q("text:p"), q("text:h")) and first:
                            b = para(child)
                            if b and b["t"] == "h":
                                flat.append(b)
                            else:
                                flat.append({"t": "li", "level": max(level, _style_level(style_name(child.get(q("text:style-name"), "")))), "ordered": lists.get(name, {}).get(level + 1, False),
                                             "c": runs_of(child, {})})
                                first = False
                        elif child.tag == q("text:list"):
                            wrapper = ET.Element("x")
                            wrapper.append(child)
                            flat += walk(wrapper, level + 1, name)
                        elif child.tag in (q("text:p"), q("text:h")):
                            b = para(child)
                            if b:
                                flat.append(b)
            elif x.tag == q("table:table"):
                rows = []
                for tr in x.iter(q("table:table-row")):
                    row = []
                    for tc in tr.findall(q("table:table-cell")):
                        runs = []
                        for p in tc.iter(q("text:p")):
                            got = runs_of(p, {})
                            if got:
                                runs += ([{"br": True}] if runs else []) + got
                        row.append(runs)
                    rows.append(row)
                if rows:
                    width = max(map(len, rows))
                    flat.append({"t": "table", "rows": _plain_header([r + [[]] * (width - len(r)) for r in rows])})
            elif x.tag in (q("text:section"), q("text:index-body"), q("text:table-of-content")):
                flat += walk(x, level, list_style)
        flat += boxes
        boxes.clear()
        if loose:
            runs = []
            drawing(loose, runs)
            flat.append({"t": "p", "c": runs})
        return flat

    body = content.find(f"{q('office:body')}/{q('office:text')}")
    blocks = _group(walk(body)) + fns
    _finish_drawings(blocks, images, jobs, notes)
    return blocks, images, sorted(notes)


def _odt_text(s):
    s = _xml(s)
    s = re.sub(r" {2,}", lambda m: f' <text:s text:c="{len(m[0]) - 1}"/>', s)
    s = re.sub(r"^ ", "<text:s/>", s)
    return s.replace("\t", "<text:tab/>").replace("\n", "<text:line-break/>")


def write_odt(blocks, title="", load=lambda src: None):
    media, spans, counter = {}, {}, {"table": 0, "note": 0}
    blocks, definitions = _prepare(blocks)

    def reference(ident):
        runs = _note_text(definitions[ident])
        counter["note"] += 1
        if ident.startswith("k"):
            author, runs = _comment(runs)
            return (f'<office:annotation><dc:creator>{_xml(author or "Lacuna Notes")}</dc:creator>'
                    f'{p(inline(runs))}</office:annotation>')
        number = sum(not k.startswith("k") for k in list(definitions)[:list(definitions).index(ident) + 1])
        return (f'<text:note text:id="ftn{counter["note"]}" text:note-class="footnote"><text:note-citation>{number}</text:note-citation>'
                f'<text:note-body>{p(inline(runs))}</text:note-body></text:note>')

    def span(r, header=False):
        flags = tuple(k for k in ("b", "i", "s", "code") if r.get(k) or (header and k == "b"))
        flags += tuple((k, r[k]) for k in ("color", "bg") if r.get(k))
        text = _odt_text(r["text"])
        if not flags:
            return text
        name = spans.setdefault(flags, f"T{len(spans) + 1}")
        return f'<text:span text:style-name="{name}">{text}</text:span>'

    def inline(runs, header=False):
        out = []
        for r in runs:
            if r.get("br"):
                out.append("<text:line-break/>")
            elif "fn" in r:
                out.append(reference(r["fn"]) if r["fn"] in definitions else _odt_text(f"[^{r['fn']}]"))
            elif "img" in r:
                data = load(r["img"])
                info = data and image_info(data)
                if not info:
                    out.append(_odt_text(f"[Bild: {r.get('alt') or r['img']}]"))
                    continue
                name = f"Pictures/image{len(media) + 1}.{info[0]}"
                media[name] = data
                w, h = _size_cm(info[1], info[2])
                out.append(f'<draw:frame draw:name="Bild{len(media)}" text:anchor-type="as-char" svg:width="{w:.2f}cm" svg:height="{h:.2f}cm">'
                           f'<draw:image xlink:href="{name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>'
                           f'<svg:desc>{_xml(r.get("alt") or "")}</svg:desc></draw:frame>')
            elif r.get("href") and _external(r["href"]):
                out.append(f'<text:a xlink:type="simple" xlink:href={quoteattr(r["href"])}>{span(r, header)}</text:a>')
            else:
                out.append(span(r, header))
        return "".join(out)

    def p(content, style="Standard"):
        return f'<text:p text:style-name="{style}">{content}</text:p>'

    def walk(bs, style="Standard"):
        out = []
        for b in bs:
            t = b["t"]
            if t == "h":
                name = "PageHeading" if b.get("page") and out else f"Heading_20_{b['level']}"
                out.append(f'<text:h text:style-name="{name}" text:outline-level="{b["level"]}">{inline(b["c"])}</text:h>')
            elif t == "p":
                out.append(p(inline(b["c"]), style))
            elif t == "code":
                out += [p(_odt_text(line), "Preformatted_20_Text") for line in b["text"].split("\n")]
            elif t == "quote":
                out += walk(b["blocks"], "Quotations")
            elif t == "hr":
                out.append(p("", "Horizontal_20_Line"))
            elif t == "table":
                counter["table"] += 1
                cols = f'<table:table-column table:number-columns-repeated="{len(b["rows"][0])}"/>'
                rows = ["<table:table-row>" + "".join(f'<table:table-cell table:style-name="Cell">{p(inline(c, n == 0))}</table:table-cell>' for c in row) + "</table:table-row>"
                        for n, row in enumerate(b["rows"])]
                head = f"<table:table-header-rows>{rows[0]}</table:table-header-rows>"
                out.append(f'<table:table table:name="Tabelle{counter["table"]}">{cols}{head}{"".join(rows[1:])}</table:table>')
            elif t == "list":
                items = []
                for item in b["items"]:
                    inner, first = [], True
                    for child in item["blocks"]:
                        if child["t"] == "p" and first:
                            box = [] if item["task"] is None else [{"text": "☒ " if item["task"] else "☐ "}]
                            inner.append(p(inline(box + child["c"])))
                            first = False
                        else:
                            inner += walk([child], style)
                    items.append(f"<text:list-item>{''.join(inner)}</text:list-item>")
                out.append(f'<text:list text:style-name="{"Numbers" if b["ordered"] else "Bullets"}">{"".join(items)}</text:list>')
        return out

    body = "".join(walk(blocks)) or p("")
    ns = " ".join(f'xmlns:{k}="{v}"' for k, v in NS.items() if k != "manifest") + ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
    head = '<?xml version="1.0" encoding="UTF-8"?>'
    fonts = f'<office:font-face-decls><style:font-face style:name="{MONO}" svg:font-family="{MONO}" style:font-pitch="fixed"/></office:font-face-decls>'
    auto = []
    for flags, name in spans.items():
        props = {"b": 'fo:font-weight="bold"', "i": 'fo:font-style="italic"', "s": 'style:text-line-through-style="solid"', "code": f'style:font-name="{MONO}"'}
        paint = {"color": "fo:color", "bg": "fo:background-color"}
        values = [props[f] if isinstance(f, str) else f'{paint[f[0]]}="{f[1]}"' for f in flags]
        auto.append(f'<style:style style:name="{name}" style:family="text"><style:text-properties {" ".join(values)}/></style:style>')
    auto.append('<style:style style:name="PageHeading" style:family="paragraph" style:parent-style-name="Heading_20_1"><style:paragraph-properties fo:break-before="page"/></style:style>')
    auto.append('<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #a0a6b4" fo:padding="0.15cm"/></style:style>')
    content = (f'{head}<office:document-content {ns} office:version="1.3">{fonts}<office:automatic-styles>{"".join(auto)}</office:automatic-styles>'
               f"<office:body><office:text>{body}</office:text></office:body></office:document-content>")

    def pstyle(name, display, pprops="", tprops="", level=None):
        lvl = f' style:default-outline-level="{level}"' if level else ""
        return (f'<style:style style:name="{name}" style:display-name="{display}" style:family="paragraph" style:parent-style-name="Standard"{lvl}>'
                f"<style:paragraph-properties {pprops}/><style:text-properties {tprops}/></style:style>")

    named = ['<style:style style:name="Standard" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="11pt"/></style:style>']
    for n, size in enumerate((18, 15, 13, 12, 11, 11), 1):
        named.append(pstyle(f"Heading_20_{n}", f"Heading {n}", 'fo:margin-top="0.4cm" fo:margin-bottom="0.2cm" fo:keep-with-next="always"', f'fo:font-size="{size}pt" fo:font-weight="bold"', n))
    named.append(pstyle("Preformatted_20_Text", "Preformatted Text", 'fo:margin-bottom="0cm" fo:background-color="#f1f3f6"', f'style:font-name="{MONO}" fo:font-size="9.5pt"'))
    named.append(pstyle("Quotations", "Quotations", 'fo:margin-left="1cm"', 'fo:font-style="italic"'))
    named.append(pstyle("Horizontal_20_Line", "Horizontal Line", 'fo:border-bottom="0.5pt solid #a0a6b4" fo:margin-bottom="0.3cm"'))
    for list_name, ordered in (("Bullets", False), ("Numbers", True)):
        levels = []
        for i in range(1, 11):
            align = (f'<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" '
                     f'fo:text-indent="-0.63cm" fo:margin-left="{0.63 * (i + 1):.2f}cm"/></style:list-level-properties>')
            if ordered:
                levels.append(f'<text:list-level-style-number text:level="{i}" style:num-suffix="." style:num-format="1">{align}</text:list-level-style-number>')
            else:
                levels.append(f'<text:list-level-style-bullet text:level="{i}" text:bullet-char="{"•◦▪"[(i - 1) % 3]}">{align}</text:list-level-style-bullet>')
        named.append(f'<text:list-style style:name="{list_name}">{"".join(levels)}</text:list-style>')
    styles = (f'{head}<office:document-styles {ns} office:version="1.3">{fonts}<office:styles>{"".join(named)}</office:styles>'
              '<office:automatic-styles><style:page-layout style:name="A4"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" '
              'fo:margin-top="2.5cm" fo:margin-bottom="2cm" fo:margin-left="2.5cm" fo:margin-right="2cm"/></style:page-layout></office:automatic-styles>'
              '<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="A4"/></office:master-styles></office:document-styles>')
    mime = "application/vnd.oasis.opendocument.text"
    entries = [("/", mime), ("content.xml", "text/xml"), ("styles.xml", "text/xml")]
    entries += [(n, "image/" + n.rsplit(".", 1)[1].replace("jpg", "jpeg")) for n in media]
    manifest = (f'{head}<manifest:manifest xmlns:manifest="{NS["manifest"]}" manifest:version="1.3">'
                + "".join(f'<manifest:file-entry manifest:full-path="{n}" manifest:media-type="{t}"/>' for n, t in entries) + "</manifest:manifest>")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(zipfile.ZipInfo("mimetype"), mime, compress_type=zipfile.ZIP_STORED)
        z.writestr("content.xml", content)
        z.writestr("styles.xml", styles)
        z.writestr("META-INF/manifest.xml", manifest)
        for name, data in media.items():
            z.writestr(name, data)
    return out.getvalue()
