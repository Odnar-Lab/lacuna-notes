"""Zeichnungen aus Word und LibreOffice als Bild: LibreOffice rendert sie, sofern es installiert ist.

An LibreOffice geht nur ein kleines Dokument mit der Zeichnung selbst, ohne Verweise nach außen,
und es läuft mit einem eigenen, leeren Profil.
"""
import copy
import io
import os
import re
import shutil
import signal
import subprocess
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

LIMIT = 40  # Zeichnungen je Dokument

OOXML = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "wpg": "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup",
}
ODF = {k: f"urn:oasis:names:tc:opendocument:xmlns:{v}:1.0" for k, v in (
    ("office", "office"), ("text", "text"), ("style", "style"), ("draw", "drawing"), ("fo", "xsl-fo-compatible"),
    ("svg", "svg-compatible"), ("dr3d", "dr3d"), ("table", "table"), ("number", "datastyle"))}
ODF["xlink"] = "http://www.w3.org/1999/xlink"
for _prefix, _uri in {**OOXML, **ODF}.items():
    ET.register_namespace(_prefix, _uri)


# Elemente, die nachladen, rechnen oder etwas ausführen könnten
ODT_DROP = {("draw", n) for n in ("image", "object", "object-ole", "plugin", "applet", "floating-frame")}
ODT_DROP |= {("office", "event-listeners"), ("office", "scripts"), ("office", "dde-source"), ("table", "table-source"),
             ("text", "section-source"), ("text", "dde-connection-decls")}


def _clean(el, drop, unwrap):
    """Kinder mit diesen Namen entfernen; bei „unwrap“ bleibt ihr sichtbarer Inhalt erhalten."""
    for child in list(el):
        _clean(child, drop, unwrap)
        at = list(el).index(child)
        if child.tag in drop:
            el.remove(child)
        elif child.tag in unwrap:
            el.remove(child)
            for offset, inner in enumerate(list(child)):
                el.insert(at + offset, inner)


def soffice():
    found = shutil.which("soffice")
    if found:
        return found
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)")):
        path = Path(base or "") / "LibreOffice" / "program" / "soffice.com"
        if base and path.is_file():
            return str(path)
    mac = Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")
    return str(mac) if mac.is_file() else None


# ---------------------------------------------------------------- Word

def docx_job(drawings, theme=None, styles=None):
    """Die w:drawing-Elemente eines Absatzes -> Auftrag (kleines .docx in passender Seitengröße) oder None."""
    wp, a, r = ("{%s}" % OOXML[k] for k in ("wp", "a", "r"))
    shapes = []
    for drawing in drawings:
        holder = drawing.find(wp + "inline")
        holder = holder if holder is not None else drawing.find(wp + "anchor")
        if holder is None:
            continue
        extent, graphic = holder.find(wp + "extent"), holder.find(a + "graphic")
        if extent is None or graphic is None:
            continue
        cx, cy = int(extent.get("cx", "0")), int(extent.get("cy", "0"))
        if not (0 <= cx < 20_000_000 and 0 <= cy < 20_000_000):
            continue
        x, y = (int(holder.findtext(f"{wp}position{axis}/{wp}posOffset") or 0) for axis in "HV")
        graphic = copy.deepcopy(graphic)
        word = "{%s}" % OOXML["w"]
        _clean(graphic, {word + "instrText", word + "fldChar"}, {word + "fldSimple"})  # keine Felder
        for el in graphic.iter():
            for key in [k for k in el.attrib if k.startswith(r)]:
                del el.attrib[key]
            for link in [c for c in el if c.tag.endswith("}hlinkClick")]:
                el.remove(link)
        shapes.append((x, y, cx, cy, graphic))
    if not shapes:
        return None
    pad = 60_000  # Rand für Linienstärke und Pfeilspitzen
    left, top = min(s[0] for s in shapes), min(s[1] for s in shapes)
    width = max(s[0] + s[2] for s in shapes) - left + 2 * pad
    height = max(s[1] + s[3] for s in shapes) - top + 2 * pad
    if not (width < 30_000_000 and height < 30_000_000):
        return None
    anchors = "".join(
        f'<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{n}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
        f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{x - left + pad}</wp:posOffset></wp:positionH>'
        f'<wp:positionV relativeFrom="page"><wp:posOffset>{y - top + pad}</wp:posOffset></wp:positionV><wp:extent cx="{cx}" cy="{cy}"/><wp:wrapNone/>'
        f'<wp:docPr id="{n}" name="d{n}"/>' + ET.tostring(graphic, encoding="unicode") + "</wp:anchor></w:drawing></w:r>"
        for n, (x, y, cx, cy, graphic) in enumerate(shapes, 1))
    w_ns = OOXML["w"]
    document = (f'<w:document xmlns:w="{w_ns}" xmlns:wp="{OOXML["wp"]}"><w:body><w:p>{anchors}</w:p>'
                f'<w:sectPr><w:pgSz w:w="{width // 635}" w:h="{height // 635}"/>'
                '<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>')
    office_type = "application/vnd.openxmlformats-officedocument."
    types = ('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
             '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
             f'<Override PartName="/word/document.xml" ContentType="{office_type}wordprocessingml.document.main+xml"/>')
    rels, parts = [], {"word/document.xml": document}
    base = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    for kind, data, ctype in (("theme", theme, "theme+xml"), ("styles", styles, "wordprocessingml.styles+xml")):
        if data:
            name = "theme/theme1.xml" if kind == "theme" else "styles.xml"
            parts["word/" + name] = data
            rels.append(f'<Relationship Id="r{kind}" Type="{base}{kind}" Target="{name}"/>')
            types += f'<Override PartName="/word/{name}" ContentType="{office_type}{ctype}"/>'
    pkg = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    parts["[Content_Types].xml"] = types + "</Types>"
    parts["_rels/.rels"] = f'{pkg}<Relationship Id="rId1" Type="{base}officeDocument" Target="word/document.xml"/></Relationships>'
    parts["word/_rels/document.xml.rels"] = pkg + "".join(rels) + "</Relationships>"
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name, data)
    return ("docx", out.getvalue())


# ---------------------------------------------------------------- LibreOffice

UNIT = {"cm": 1.0, "mm": 0.1, "in": 2.54, "pt": 2.54 / 72, "pc": 2.54 / 6, "px": 2.54 / 96}


def _cm(value):
    m = re.match(r"\s*(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)?", value or "")
    return float(m[1]) * UNIT[m[2] or "cm"] if m else None


def _translate(el):
    m = re.search(r"translate\s*\(\s*([^\s,)]+)[\s,]+([^\s,)]+)\s*\)", el.get("{%s}transform" % ODF["draw"], ""))
    return (m, _cm(m[1]) or 0, _cm(m[2]) or 0) if m else None


def _points(el):
    """Eckpunkte einer Form in cm (auch für Gruppen)."""
    s = "{%s}" % ODF["svg"]
    out = []
    for e in el.iter():
        x, y, w, h = (_cm(e.get(s + k)) for k in ("x", "y", "width", "height"))
        moved = _translate(e)
        if moved:
            x, y = moved[1], moved[2]
        if x is not None and y is not None:
            out += [(x, y), (x + (w or 0), y + (h or 0))]
        for i in ("1", "2"):
            px, py = _cm(e.get(s + "x" + i)), _cm(e.get(s + "y" + i))
            if px is not None and py is not None:
                out.append((px, py))
    return out


def _move(el, dx, dy):
    s = "{%s}" % ODF["svg"]
    for e in el.iter():
        for key, delta in (("x", dx), ("x1", dx), ("x2", dx), ("y", dy), ("y1", dy), ("y2", dy)):
            value = _cm(e.get(s + key))
            if value is not None:
                e.set(s + key, f"{value + delta:.4f}cm")
        moved = _translate(e)
        if moved:
            key = "{%s}transform" % ODF["draw"]
            m, x, y = moved
            e.set(key, e.get(key)[:m.start()] + f"translate ({x + dx:.4f}cm {y + dy:.4f}cm)" + e.get(key)[m.end():])


def odt_job(shapes, automatic, named):
    """Formen eines Absatzes + Formatvorlagen -> Auftrag (flaches .fodt in passender Seitengröße) oder None."""
    shapes = [copy.deepcopy(x) for x in shapes]
    points = [p for x in shapes for p in _points(x)]
    if not points:
        return None
    left, top = min(x for x, _ in points), min(y for _, y in points)
    width, height = max(x for x, _ in points) - left, max(y for _, y in points) - top
    if not (width < 100 and height < 100):
        return None
    pad = 0.15
    text, draw = "{%s}" % ODF["text"], "{%s}" % ODF["draw"]
    for shape in shapes:
        _move(shape, pad - left, pad - top)
        shape.set(text + "anchor-type", "page")
        shape.set(text + "anchor-page-number", "1")
        drop = {"{%s}%s" % (ODF[p], n) for p, n in ODT_DROP}
        _clean(shape, drop, {text + "dde-connection"})
    office, style, fo = ("{%s}" % ODF[k] for k in ("office", "style", "fo"))
    root = ET.Element(office + "document", {office + "version": "1.3", office + "mimetype": "application/vnd.oasis.opendocument.text"})
    styles = ET.SubElement(root, office + "styles")
    styles.extend(copy.deepcopy(x) for x in named)
    auto = ET.SubElement(root, office + "automatic-styles")
    auto.extend(copy.deepcopy(x) for x in automatic if x.tag != style + "page-layout")
    layout = ET.SubElement(auto, style + "page-layout", {style + "name": "LN"})
    ET.SubElement(layout, style + "page-layout-properties", {
        fo + "page-width": f"{width + 2 * pad:.3f}cm", fo + "page-height": f"{height + 2 * pad:.3f}cm", fo + "margin": "0cm"})
    masters = ET.SubElement(root, office + "master-styles")
    ET.SubElement(masters, style + "master-page", {style + "name": "Standard", style + "page-layout-name": "LN"})
    body = ET.SubElement(ET.SubElement(root, office + "body"), office + "text")
    body.extend(shapes)
    ET.SubElement(body, text + "p")
    for e in root.iter():
        e.attrib.pop("{%s}href" % ODF["xlink"], None)
    return ("fodt", ET.tostring(root, encoding="utf-8", xml_declaration=True))


# ---------------------------------------------------------------- Rendern

def _run(command, timeout):
    """Start ohne Ausgabekanäle; bei Zeitüberschreitung wird der ganze Prozessbaum beendet."""
    try:
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=os.name != "nt", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError:
        return False
    try:
        process.wait(timeout)
        return True
    except subprocess.TimeoutExpired:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True)
        else:
            os.killpg(process.pid, signal.SIGKILL)
        process.wait(10)
        return False


def render(jobs):
    """[(Endung, Bytes)] -> [PNG-Bytes oder None]; alles in einem Aufruf von LibreOffice."""
    result = [None] * len(jobs)
    program = soffice()
    if not program or not jobs:
        return result
    with tempfile.TemporaryDirectory(prefix="ln-draw-", ignore_cleanup_errors=True) as tmp:
        tmp = Path(tmp)
        sources = []
        for n, (ext, data) in enumerate(jobs[:LIMIT]):
            sources.append(tmp / f"d{n}.{ext}")
            sources[-1].write_bytes(data)
        command = [program, f"-env:UserInstallation={(tmp / 'profile').as_uri()}", "--headless", "--norestore",
                   "--convert-to", "png", "--outdir", str(tmp / "out"), *map(str, sources)]
        if not _run(command, 60 + 5 * len(sources)):
            return result
        for n in range(len(sources)):
            png = tmp / "out" / f"d{n}.png"
            if png.is_file():
                result[n] = png.read_bytes()
    return result
