"""Import: Markdown-Ordner oder ZIP (Obsidian, Logseq, Joplin-Export), Word, LibreOffice, HTML, Text."""
import base64
import io
import os
import posixpath
import re
import zipfile
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote

from . import md, office
from . import parse as P
from .notebook import META_FILE, Fail, atomic_write

IGNORED = {".git", ".svn", ".hg", "__MACOSX", "node_modules", ".obsidian", ".trash", ".lacuna-notes-trash", ".lacuna-notes-history", ".DS_Store", "Thumbs.db", "desktop.ini"}
MAX_FILE, MAX_TOTAL, MAX_COUNT = 100_000_000, 500_000_000, 10_000
DOC_EXT = ("docx", "odt", "html", "htm", "txt", "md", "markdown")

SOURCES = [
    {"id": "markdown", "label": "Markdown, Obsidian, Joplin", "description": "Ordner oder ZIP mit .md-Dateien",
     "help": "Wähle den Ordner (bei Obsidian der Vault-Ordner, bei Joplin der Export als „MD - Markdown“) oder eine ZIP-Datei. Die Ordnerstruktur wird zu Namensräumen.",
     "pick": ["folder", "file"], "exts": ["zip", "md", "markdown"], "multi": True, "base": "Markdown-Import", "pageExts": ["md", "markdown"]},
    {"id": "documents", "label": "Word, LibreOffice, HTML, Text", "description": "Einzelne Dateien oder Ordner",
     "help": "Wähle .docx-, .odt-, .html- oder .txt-Dateien oder einen Ordner. Bilder werden als Anhänge übernommen.",
     "pick": ["file", "folder"], "exts": list(DOC_EXT), "multi": True, "base": "Dokumente-Import", "pageExts": list(DOC_EXT)},
    {"id": "split", "label": "Dokument nach Überschriften aufteilen", "description": "Jede Überschrift wird eine Seite, Unterpunkte werden Unterseiten",
     "help": "Wähle ein Dokument (.docx oder .odt) mit Überschriften-Formatvorlagen.",
     "pick": ["file"], "exts": ["docx", "odt"], "multi": False, "base": "Dokument-Import", "pageExts": ["docx", "odt"]},
]


def ext_of(path):
    return posixpath.splitext(path)[1][1:].lower()


def open_sources(paths):
    """Liste (relativer Pfad, Lesefunktion, Größe, Änderungszeit) aus Ordnern, ZIP-Dateien und Einzeldateien."""
    out, total = [], 0

    def add(rel, read, size, mtime):
        nonlocal total
        parts = rel.split("/")
        if any(p in IGNORED or p in ("", ".", "..") for p in parts) or parts[-1].startswith(("._", "~$")):
            return
        total += size
        if size > MAX_FILE or total > MAX_TOTAL or len(out) >= MAX_COUNT:
            raise Fail("Die Quelle ist zu groß für den Import.")
        out.append((P.nfc(rel), read, size, mtime))

    for p in map(Path, paths):
        if p.is_dir():
            for base, dirs, files in os.walk(p):
                dirs[:] = [d for d in dirs if d not in IGNORED and not os.path.islink(os.path.join(base, d))]
                for f in sorted(files):
                    path = Path(base, f)
                    if path.is_symlink():
                        continue
                    st = path.stat()
                    add(path.relative_to(p).as_posix(), path.read_bytes, st.st_size, st.st_mtime)
        elif p.is_file() and p.suffix.lower() == ".zip":
            if p.stat().st_size > MAX_TOTAL:
                raise Fail("Die Quelle ist zu groß für den Import.")
            try:
                z = zipfile.ZipFile(io.BytesIO(p.read_bytes()))
            except zipfile.BadZipFile:
                raise Fail("Das ZIP-Archiv konnte nicht gelesen werden.")
            for info in z.infolist():
                if not info.is_dir():
                    add(info.filename.replace("\\", "/").lstrip("/"), lambda z=z, i=info: z.read(i), info.file_size, 0)
        elif p.is_file():
            st = p.stat()
            add(p.name, p.read_bytes, st.st_size, st.st_mtime)
        else:
            raise Fail(f"Quelle nicht gefunden: {p}")
    return out


class Sink:
    """Schreibt Seiten und Anhänge in ein Notizbuch, ohne Vorhandenes zu überschreiben."""

    def __init__(self, root, base=""):
        self.root, self.used, self.base = Path(root), set(), []
        self.stats = {"pages": 0, "files": 0, "warnings": []}
        if base:
            name = seg = P.sanitize_name(base)
            n = 2
            while self._taken([name]):
                name, n = f"{seg} ({n})", n + 1
            self.base = [name]

    def _taken(self, segs):
        path = self.root.joinpath(*segs)
        return "/".join(segs).lower() in self.used or Path(str(path) + ".md").exists() or path.exists()

    def warn(self, message):
        if len(self.stats["warnings"]) < 200:
            self.stats["warnings"].append(message)

    def reserve(self, segs):
        clean = [P.sanitize_name(s) for s in segs]
        name, n = clean[-1], 2
        while self._taken(self.base + clean[:-1] + [name]):
            name, n = f"{clean[-1]} ({n})", n + 1
        full = self.base + clean[:-1] + [name]
        self.used.add("/".join(full).lower())
        return ":".join(full)

    def write(self, page_id, text, mtime=0):
        file = self.root.joinpath(*page_id.split(":"))
        file = file.parent / (file.name + ".md")
        atomic_write(file, text)
        if mtime > 0:
            os.utime(file, (mtime, mtime))
        self.stats["pages"] += 1

    def attach(self, page_id, name, data):
        folder = self.root.joinpath(*page_id.split(":"))
        folder.mkdir(parents=True, exist_ok=True)
        stem, ext = posixpath.splitext(P.sanitize_name(name))
        file, n = stem + ext, 2
        while (folder / file).exists():
            file, n = f"{stem} ({n}){ext}", n + 1
        (folder / file).write_bytes(data)
        self.stats["files"] += 1
        return "/".join(quote(x, safe="!'()*") for x in (P.leaf_of(page_id), file))

    def raw(self, rel, data):
        dest = self.root.joinpath(*self.base, *[P.sanitize_name(s) for s in rel.split("/")])
        if dest.exists() or dest.name == META_FILE:
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        self.stats["files"] += 1


def all_runs(blocks):
    for b in blocks:
        yield from ([b["c"]] if "c" in b else [])
        for row in b.get("rows", []):
            yield from row
        yield from all_runs(b.get("blocks", []))
        for item in b.get("items", []):
            yield from all_runs(item["blocks"])


def picture_type(data):
    """Endung nach dem tatsächlichen Inhalt, nie nach dem Namen in der Quelle; None = kein Bild."""
    info = office.image_info(data)
    if info:
        return info[0]
    if data[:2] == b"BM":
        return "bmp"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data.lstrip()[:5] in (b"<svg ", b"<?xml") and b"<svg" in data[:2000]:
        return "svg"
    return None


def place_images(blocks, images, sink, page_id):
    done = {}
    for runs in all_runs(blocks):
        for r in runs:
            if r.get("img") in images:
                key = r["img"]
                kind = picture_type(images[key])
                if not kind:
                    alt = r.get("alt") or "Bild"
                    r.clear()
                    r["text"] = f"({alt}: Bildformat nicht übernommen)"
                    sink.warn(f"{page_id}: ein Bild in unbekanntem Format wurde nicht übernommen.")
                    continue
                done[key] = done.get(key) or sink.attach(page_id, "bild." + kind, images[key])
                r["img"] = done[key]
        # @Name wäre in Lacuna Notes ein Tag
        for r in runs:
            if "text" in r and not r.get("code"):
                r["text"] = re.sub(r"(^|[\s(])@(?=\w)", "\\1\uE000@", r["text"])


def to_markdown(blocks):
    return md.write(blocks).replace("\uE000", "\\")


def with_title(title, body):
    body = body.lstrip("\n")
    return body if re.match(r"#\s+\S", body) else f"# {title}\n\n{body}".rstrip() + "\n"


class HtmlReader(HTMLParser):
    BLOCKS = {"p", "div", "section", "article", "header", "footer", "main", "body", "figure"}
    MARKS = {"b": "b", "strong": "b", "i": "i", "em": "i", "s": "s", "del": "s", "strike": "s", "code": "code"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = []
        self.stack = [self.root]  # Ziel für neue Blöcke
        self.runs, self.fmt, self.skip, self.pre, self.level = [], [], 0, None, 0
        self.lists, self.table, self.images = [], None, {}

    def flush(self):
        runs, self.runs = md.merge(self.runs), []
        if runs and "text" in runs[0]:
            runs[0]["text"] = runs[0]["text"].lstrip()
        if runs and "text" in runs[-1]:
            runs[-1]["text"] = runs[-1]["text"].rstrip()
        runs = [r for r in runs if r.get("text", True) != ""]
        if not runs:
            return
        if self.level:
            self.stack[-1].append({"t": "h", "level": self.level, "c": runs})
        else:
            self.stack[-1].append({"t": "p", "c": runs})

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("ul", "ol", "blockquote") and len(self.stack) > md.MAX_DEPTH:
            self.flush()
        elif tag in ("script", "style", "title", "noscript", "template"):
            self.skip += 1
        elif tag in self.MARKS and self.pre is None:
            self.fmt.append((tag, self.MARKS[tag], True))
        elif tag == "a":
            self.fmt.append((tag, "href", a.get("href") or ""))
        elif tag == "br":
            if self.pre is not None:
                self.pre.append("\n")
            else:
                self.runs.append({"br": True})
        elif tag == "img" and a.get("src"):
            src = a["src"]
            m = re.match(r"data:image/([a-z0-9]+)[a-z+]*;base64,(.*)$", src, re.S | re.I)
            if m:
                key = f"doc-image-{len(self.images)}.{m[1].lower()}"
                self.images[key] = base64.b64decode(m[2] + "==")
                src = key
            self.runs.append({"img": src, "alt": a.get("alt") or ""})
        elif tag in self.BLOCKS:
            self.flush()
        elif re.fullmatch("h[1-6]", tag):
            self.flush()
            self.level = int(tag[1])
        elif tag in ("ul", "ol"):
            self.flush()
            block = {"t": "list", "ordered": tag == "ol", "items": []}
            self.stack[-1].append(block)
            self.lists.append((block, len(self.stack)))
        elif tag == "li" and self.lists:
            self.flush()
            block, depth = self.lists[-1]
            del self.stack[depth:]
            item = {"task": None, "blocks": []}
            block["items"].append(item)
            self.stack.append(item["blocks"])
        elif tag == "input" and a.get("type") == "checkbox" and self.lists and self.lists[-1][0]["items"]:
            self.lists[-1][0]["items"][-1]["task"] = "checked" in a
        elif tag == "blockquote":
            self.flush()
            block = {"t": "quote", "blocks": []}
            self.stack[-1].append(block)
            self.stack.append(block["blocks"])
        elif tag == "pre":
            self.flush()
            self.pre = []
        elif tag == "hr":
            self.flush()
            self.stack[-1].append({"t": "hr"})
        elif tag == "table" and self.table is None:
            self.flush()
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.table.append([])
        elif tag in ("td", "th"):
            self.runs = []

    def handle_endtag(self, tag):
        if tag in ("script", "style", "title", "noscript", "template"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.MARKS or tag == "a":
            for i in range(len(self.fmt) - 1, -1, -1):
                if self.fmt[i][0] == tag:
                    del self.fmt[i]
                    break
        elif tag in ("td", "th") and self.table:
            self.table[-1].append(md.merge(self.runs))
            self.runs = []
        elif self.table is not None and tag == "table":
            rows = [r for r in self.table if r]
            self.table, self.runs = None, []
            if rows:
                width = max(map(len, rows))
                self.stack[-1].append({"t": "table", "rows": [r + [[]] * (width - len(r)) for r in rows]})
        elif self.table is not None:
            return
        elif tag in self.BLOCKS or re.fullmatch("h[1-6]", tag):
            self.flush()
            self.level = 0
        elif tag in ("ul", "ol") and self.lists:
            self.flush()
            _, depth = self.lists.pop()
            del self.stack[depth:]
        elif tag == "li" and self.lists:
            self.flush()
            del self.stack[self.lists[-1][1]:]
        elif tag == "blockquote" and len(self.stack) > 1:
            self.flush()
            self.stack.pop()
        elif tag == "pre" and self.pre is not None:
            self.stack[-1].append({"t": "code", "text": "".join(self.pre).strip("\n")})
            self.pre = None

    def handle_data(self, data):
        if self.skip:
            return
        if self.pre is not None:
            self.pre.append(data)
            return
        text = re.sub(r"\s+", " ", data)
        if text.strip() or self.runs:
            self.runs.append({"text": text, **{k: v for _, k, v in self.fmt if v}})


def read_html(data):
    reader = HtmlReader()
    reader.feed(data.decode("utf-8", errors="replace"))
    reader.close()
    reader.flush()
    return reader.root, reader.images, []


def read_document(path, data):
    ext = ext_of(path)
    if ext == "docx":
        return office.read_docx(data)
    if ext == "odt":
        return office.read_odt(data)
    return read_html(data)


def import_markdown(entries, sink):
    pages = [e for e in entries if ext_of(e[0]) in ("md", "markdown")]
    for rel, read, _, mtime in pages:
        stem = posixpath.splitext(rel)[0]
        page_id = sink.reserve(stem.split("/"))
        text = read().decode("utf-8-sig", errors="replace").replace("\r\n", "\n")
        # Obsidian: Ordner in Wiki-Links werden zu Namensräumen, Einbettungen zu Links
        text = re.sub(r"\[\[([^\[\]\n|#]+)", lambda m: "[[" + m[1].replace("/", ":"), text)
        sink.write(page_id, text, mtime)
        if page_id.split(":")[-1] != P.sanitize_name(stem.split("/")[-1]):
            sink.warn(f"{rel}: als „{page_id}“ gespeichert, weil der Name schon vergeben war.")
    for rel, read, _, _ in entries:
        if ext_of(rel) not in ("md", "markdown"):
            sink.raw(rel, read())


def import_documents(entries, sink):
    by_path = {e[0].lower(): e for e in entries}
    for rel, read, _, mtime in entries:
        if ext_of(rel) not in DOC_EXT:
            continue
        page_id = sink.reserve(posixpath.splitext(rel)[0].split("/"))
        title = P.leaf_of(page_id)
        try:
            data = read()
            if ext_of(rel) in ("txt", "md", "markdown"):
                text = data.decode("utf-8-sig", errors="replace").replace("\r\n", "\n")
            else:
                blocks, images, notes = read_document(rel, data)
                for note in notes:
                    sink.warn(f"{rel}: {note}")
                for runs in all_runs(blocks):  # lokale Bilder neben HTML-Dateien mitnehmen
                    for r in runs:
                        src = r.get("img", "")
                        if src and src not in images and not re.match(r"[a-z]+:", src, re.I):
                            other = by_path.get(posixpath.normpath(posixpath.join(posixpath.dirname(rel), unquote(src))).lower())
                            if other:
                                images[src] = other[1]()
                place_images(blocks, images, sink, page_id)
                text = to_markdown(blocks)
            sink.write(page_id, with_title(title, text), mtime)
        except Exception as e:  # eine kaputte Datei darf den Import nicht abbrechen
            sink.warn(f"{rel}: {e}")


def import_split(entries, sink):
    for rel, read, _, mtime in entries:
        if ext_of(rel) not in ("docx", "odt"):
            continue
        name = posixpath.splitext(posixpath.basename(rel))[0]
        try:
            blocks, images, notes = read_document(rel, read())
        except Exception as e:
            sink.warn(f"{rel}: {e}")
            continue
        for note in notes:
            sink.warn(f"{rel}: {note}")
        root = {"level": 0, "title": name, "blocks": [], "children": []}
        stack = [root]
        footnotes = [b for b in blocks if b["t"] == "fn"]
        for b in blocks:
            if b["t"] == "fn":
                continue
            if b["t"] == "h":
                title = "".join(r.get("text", "") for r in b["c"]).strip() or "Ohne Titel"
                node = {"level": b["level"], "title": title, "blocks": [], "children": []}
                while stack[-1]["level"] >= b["level"]:
                    stack.pop()
                stack[-1]["children"].append(node)
                stack.append(node)
                marks = [r for r in b["c"] if "fn" in r]  # Fußnote an der Überschrift nicht verlieren
                if marks:
                    node["blocks"].append({"t": "p", "c": marks})
            else:
                stack[-1]["blocks"].append(b)

        notes_by_id = {b["id"]: b for b in footnotes}

        def order(children):
            """Seiten werden nach Namen sortiert; ein Zahlenpräfix hält die Reihenfolge des Dokuments."""
            if len(children) < 2 or all(re.match(r"\d", c["title"]) for c in children):
                return [c["title"] for c in children]
            width = max(2, len(str(len(children))))
            return [f"{n:0{width}d} {c['title']}" for n, c in enumerate(children, 1)]

        def save(node, segs):
            page_id = sink.reserve(segs)
            names = order(node["children"])
            links = []
            for child, child_name in zip(node["children"], names):
                short = re.sub(r"\s*:\s+", " – ", child_name)[:60].strip()
                child_id = save(child, page_id.split(":")[len(sink.base):] + [short])
                links.append({"task": None, "blocks": [{"t": "p", "c": [{"text": child["title"], "href": "wiki:" + child_id}]}]})
            refs = [r["fn"] for runs in all_runs(node["blocks"]) for r in runs if "fn" in r]
            own = node["blocks"] + [notes_by_id[i] for i in dict.fromkeys(refs) if i in notes_by_id]
            place_images(own, images, sink, page_id)
            body = own + ([{"t": "h", "level": 2, "c": [{"text": "Unterseiten"}]}, {"t": "list", "ordered": False, "items": links}] if links else [])
            sink.write(page_id, f"# {md.escape(node['title'])}\n\n{to_markdown(body)}".rstrip() + "\n", mtime)
            return page_id

        if len(root["children"]) == 1 and not root["blocks"]:
            save(root["children"][0], [root["children"][0]["title"]])
        else:
            save(root, [name])


def preview(kind, paths):
    source = next((s for s in SOURCES if s["id"] == kind), None)
    if not source or not paths:
        raise Fail("Bitte zuerst eine Quelle wählen.")
    entries = open_sources(paths)
    pages = sum(ext_of(e[0]) in source["pageExts"] for e in entries)
    return {"pages": pages, "files": len(entries) - pages, "bytes": sum(e[2] for e in entries), "flavor": None}


def run(kind, paths, mode, dest, name="", namespace=""):
    source = next((s for s in SOURCES if s["id"] == kind), None)
    if not source or not paths:
        raise Fail("Bitte zuerst eine Quelle wählen.")
    entries = open_sources(paths)
    if mode == "new":
        dest = Path(dest)
        if dest.exists() and any(dest.iterdir()):
            raise Fail("Der Zielordner ist nicht leer")
        dest.mkdir(parents=True, exist_ok=True)
        sink = Sink(dest)
    else:
        sink = Sink(dest, namespace or source["base"])
    {"markdown": import_markdown, "documents": import_documents, "split": import_split}[kind](entries, sink)
    if not sink.stats["pages"]:
        raise Fail("Es wurden keine Seiten importiert. " + " ".join(sink.stats["warnings"][:1]))
    if mode == "new":
        meta = f'{{"format": 1, "name": {__import__("json").dumps(name)}, "created": "{datetime.now().isoformat(timespec="seconds")}"}}\n'
        atomic_write(Path(dest) / META_FILE, meta)
    return {"stats": sink.stats, "namespace": ":".join(sink.base)}
