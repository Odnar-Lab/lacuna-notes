"""Ein Notizbuch ist ein Ordner mit Markdown-Dateien:
Seite "Projekte:Alpha" -> Projekte/Alpha.md, Anhänge -> Projekte/Alpha/<Datei>."""
import hashlib
import json
import os
import re
import secrets
import shutil
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from . import parse as P

META_FILE = "lacuna-notes.json"
TRASH_DIR = ".lacuna-notes-trash"
HISTORY_DIR = ".lacuna-notes-history"
BOARD_DIR = "Boards"
INBOX = "Inbox"
TEMPLATES = "Vorlagen"
INBOX_HEAD = "# Inbox\n\nSchnell erfasste Gedanken. Einmal pro Woche einsortieren.\n"
STARTER_TEMPLATES = {
    "Besprechung": "# Besprechung\n\n{{kalender}} · {{uhrzeit}} Uhr\n\n## Teilnehmende\n\n- \n\n## Themen\n\n- \n\n## Beschlüsse\n\n- \n\n## Aufgaben\n\n- [ ] \n",
    "Projektstart": "# Projekt\n\nStart: {{kalender}}\n\n## Ziel\n\n\n\n## Beteiligte\n\n- \n\n## Meilensteine\n\n- [ ] \n\n## Offene Fragen\n\n- \n",
    "Tagesplan": "# Tagesplan\n\n{{wochentag}}, {{datum}}\n\n## Wichtigstes\n\n- [ ] \n\n## Termine\n\n- \n\n## Notizen\n\n",
}
WELCOME = """# Willkommen in „%s“

Dein Notizbuch ist ein normaler Ordner mit Markdown-Dateien.

- **Neue Seite:** `Strg+N` · **Seite öffnen:** `Strg+P` · **Volltextsuche:** `Strg+Umschalt+F`
- **Verknüpfen:** schreibe `[[` und wähle eine Seite
- **Unterseiten:** `[[Projekte:Neue Idee]]` legt die Seite im Namensraum *Projekte* an

- [ ] Erste Aufgabe abhaken
"""
WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
KEEP_VERSIONS, MIN_GAP = 30, 300
MAX_PAGE = 10_000_000


class Fail(Exception):
    """Fehler, dessen Text die Oberfläche anzeigen darf."""


def sha(text):
    return hashlib.sha1(text.encode("utf-8", "surrogatepass")).hexdigest()


def normalize(raw):
    return P.nfc(raw.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n"))


def atomic_write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(4)}.tmp")
    tmp.write_bytes(data.encode("utf-8") if isinstance(data, str) else data)
    for attempt in range(6):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:  # Virenscanner oder OneDrive halten die Datei kurz fest
            time.sleep(0.06 * (attempt + 1))
    try:
        path.write_bytes(tmp.read_bytes())
    finally:
        tmp.unlink(missing_ok=True)


def is_link(path):
    """Verknüpfung oder Junction (Cloud-Platzhalter von OneDrive zählen nicht dazu)."""
    return os.path.islink(path) or getattr(os.path, "isjunction", lambda p: False)(path)


def natural(s):
    return [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", P.fold(s)) if x]


class Notebook:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.pages = {}
        self.meta = {"format": 1, "name": self.root.name}
        self._resolver = None

    # ------------------------------------------------------------ Öffnen

    @staticmethod
    def is_notebook(root):
        return (Path(root) / META_FILE).is_file()

    @classmethod
    def open(cls, root):
        nb = cls(root)
        if not nb.root.is_dir():
            raise Fail(f"Kein Ordner: {root}")
        meta = nb.root / META_FILE
        try:
            data = json.loads(meta.read_text("utf-8"))
            if isinstance(data, dict):
                nb.meta.update(data)
        except (OSError, ValueError):
            if not meta.exists():
                atomic_write(meta, json.dumps(nb.meta, ensure_ascii=False, indent=2) + "\n")
        nb.scan()
        return nb

    @classmethod
    def create(cls, root, name, welcome=True):
        root = Path(root)
        root.mkdir(parents=True, exist_ok=True)
        if not (root / META_FILE).exists():
            meta = {"format": 1, "name": name, "created": datetime.now().isoformat(timespec="seconds")}
            atomic_write(root / META_FILE, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
        nb = cls.open(root)
        if welcome and not nb.pages:
            nb.create_page("Willkommen", WELCOME % nb.name)
        return nb

    @property
    def name(self):
        return str(self.meta.get("name") or self.root.name)

    # ------------------------------------------------------------ Pfade

    def abs(self, rel):
        """Pfad im Notizbuch. Alles, was nach dem Auflösen (auch über Verknüpfungen) außerhalb läge, wird abgelehnt."""
        # Erst rein am Text prüfen: schon das Auflösen eines Netzwerkpfads würde dorthin verbinden
        parts = [s for s in str(rel).replace("\\", "/").split("/") if s]
        if any(":" in s or "\0" in s for s in parts):
            raise Fail("Ungültiger Pfad")
        p = self.root.joinpath(*parts)
        real = p.resolve()
        if real != self.root and self.root not in real.parents:
            raise Fail("Pfad liegt außerhalb des Notizbuchs")
        return p

    def page_path(self, i):
        if not P.is_valid_id(i):
            raise Fail(f"Ungültiger Seitenname: {i}")
        return self.abs(i.replace(":", "/") + ".md")

    def page_dir(self, i):
        if not P.is_valid_id(i):
            raise Fail(f"Ungültiger Seitenname: {i}")
        return self.abs(i.replace(":", "/"))

    # ------------------------------------------------------------ Index

    def _files(self):
        found = {}
        for base, dirs, files in os.walk(self.root):
            dirs[:] = [d for d in dirs if not d.startswith(".") and not is_link(os.path.join(base, d))]
            for f in files:
                if f.startswith(".") or not f.lower().endswith(".md") or ":" in f:
                    continue
                path = Path(base, f)
                try:
                    if path.is_symlink():
                        self.abs(path.relative_to(self.root).as_posix())
                    st = path.stat()
                    if st.st_size > MAX_PAGE:
                        continue
                except (OSError, Fail):
                    continue
                rel = path.relative_to(self.root).as_posix()
                found[P.nfc(rel[:-3]).replace("/", ":")] = (path, st)
        return found

    def _ingest(self, i, path, st, raw):
        text = normalize(raw)
        parsed = P.parse_page(text)
        m = re.fullmatch(r"Journal:(\d{4}):(\d{2}):(\d{2})", i)
        if m:  # Aufgaben ohne eigenes Datum gelten für den Tag der Tagesseite
            for t in parsed["tasks"]:
                t["due"] = t["due"] or "-".join(m.groups())
        entry = {"id": i, "name": P.leaf_of(i), "parent": P.parent_of(i), "path": path, "mtime": st.st_mtime_ns,
                 "mtimeMs": st.st_mtime * 1000, "size": st.st_size, "hash": sha(text), "content": text,
                 "fold": P.fold(text), "foldName": P.fold(P.leaf_of(i)), **parsed}
        self.pages[i] = entry
        return entry

    def scan(self):
        if not self.root.is_dir():
            raise Fail("Der Notizbuch-Ordner ist nicht erreichbar.")
        found = self._files()
        added, changed, removed = [], [], []
        for i in list(self.pages):
            if i not in found:
                self.snapshot(i, self.pages[i]["content"], force=True)
                del self.pages[i]
                removed.append(i)
        for i, (path, st) in found.items():
            cur = self.pages.get(i)
            if cur and cur["mtime"] == st.st_mtime_ns and cur["size"] == st.st_size:
                continue
            try:
                raw = path.read_text("utf-8", errors="replace")
            except OSError:
                continue
            entry = self._ingest(i, path, st, raw)
            if not cur:
                added.append(i)
            elif cur["hash"] != entry["hash"]:
                changed.append(i)
                self.snapshot(i, cur["content"], force=True)  # Änderung von außen
        if added or removed:
            self._resolver = None
        return {"added": added, "changed": changed, "removed": removed}

    def resolver(self):
        if not self._resolver:
            self._resolver = P.Resolver(self.pages)
        return self._resolver

    def find(self, i):
        return self.resolver().find(i)

    def list(self):
        return [{k: p[k] for k in ("id", "name", "parent", "mtimeMs", "tags")} for p in self.pages.values()]

    def tree(self):
        nodes, roots = {}, []

        def ensure(i):
            if i not in nodes:
                nodes[i] = {"id": i, "name": P.leaf_of(i), "exists": False, "children": []}
                parent = P.parent_of(i)
                (ensure(parent)["children"] if parent else roots).append(nodes[i])
            return nodes[i]

        for i in self.pages:
            ensure(i)["exists"] = True
        for arr in [roots] + [n["children"] for n in nodes.values()]:
            arr.sort(key=lambda n: natural(n["name"]))
        return roots

    # ------------------------------------------------------------ Seiten

    def _disk(self, i):
        path = self.page_path(i)
        try:
            raw = path.read_text("utf-8", errors="replace")
            return normalize(raw), path.stat()
        except FileNotFoundError:
            return None

    def read_page(self, i):
        i = self.find(i) or i
        disk = self._disk(i)
        if not disk:
            return {"id": i, "exists": False, "content": "", "hash": None, "mtimeMs": 0}
        text, st = disk
        if self.pages.get(i, {}).get("hash") != sha(text):
            self._ingest(i, self.page_path(i), st, text)
            self._resolver = None
        return {"id": i, "exists": True, "content": text, "hash": sha(text), "mtimeMs": st.st_mtime * 1000}

    def write_page(self, i, content, base_hash=None, force=False):
        i = self.find(i) or i
        text, path = normalize(content), self.page_path(i)
        disk = self._disk(i)
        if disk:
            old, st = disk
            if sha(old) == sha(text):
                self._ingest(i, path, st, old)
                return {"ok": True, "hash": sha(old), "mtimeMs": st.st_mtime * 1000, "created": False, "unchanged": True}
            if not force and base_hash != sha(old):
                return {"conflict": True, "diskContent": old, "diskHash": sha(old)}
            self.snapshot(i, old, force=force)
        atomic_write(path, text)
        st = path.stat()
        if i not in self.pages:
            self._resolver = None
        self._ingest(i, path, st, text)
        return {"ok": True, "hash": sha(text), "mtimeMs": st.st_mtime * 1000, "created": not disk}

    def create_page(self, i, content=None):
        clean = P.sanitize_id(i)
        if not clean:
            raise Fail("Leerer Seitenname")
        existing = self.find(clean)
        if existing:
            return {"id": existing, "created": False}
        if self._disk(clean):
            self.scan()
            return {"id": self.find(clean) or clean, "created": False}
        r = self.write_page(clean, content if content is not None else f"# {P.leaf_of(clean)}\n\n")
        return {"id": clean, "created": bool(r.get("ok"))}

    def open_link(self, target, from_id):
        r = self.resolver().resolve(target, from_id or "")
        if r["id"]:
            return {"id": r["id"], "anchor": r["anchor"], "created": False}
        made = self.create_page(r["suggested"])
        return {"id": made["id"], "anchor": r["anchor"], "created": made["created"]}

    def conflict_copy(self, i, content):
        stamp = datetime.now().strftime("%Y-%m-%d %H-%M")
        new, n = P.sanitize_id(f"{i} (Konflikt {stamp})"), 2
        while self.find(new):
            new, n = P.sanitize_id(f"{i} (Konflikt {stamp} {n})"), n + 1
        self.write_page(new, content)
        return {"id": new}

    def move_page(self, old, new):
        old, new = self.find(old) or old, P.sanitize_id(new)
        if not P.is_valid_id(old) or not new:
            raise Fail("Ungültiger Seitenname")
        if old == new:
            return {"moved": [], "rewritten": []}
        if P.key(new).startswith(P.key(old) + ":"):
            raise Fail("Eine Seite kann nicht in ihre eigene Unterseite verschoben werden")
        self.scan()
        mapping = {i: new + i[len(old):] for i in self.pages if i == old or i.startswith(old + ":")}
        same_key = P.key(old) == P.key(new)
        if not same_key:
            for to in mapping.values():
                if self.find(to):
                    raise Fail(f"Die Seite „{to.replace(':', ' › ')}“ existiert bereits")
        old_file, new_file = self.page_path(old), self.page_path(new)
        old_dir, new_dir = self.page_dir(old), self.page_dir(new)
        has_file, has_dir = old_file.is_file(), old_dir.is_dir()
        if not has_file and not has_dir:
            raise Fail(f"Seite nicht gefunden: {old}")
        if not same_key and ((has_file and new_file.exists()) or (has_dir and new_dir.exists())):
            raise Fail("Am Ziel existiert bereits eine Datei oder ein Ordner")

        before, after = self.resolver(), P.Resolver([mapping.get(i, i) for i in self.pages])
        keys = [P.key(mapping.get(i, i)) for i in self.pages]
        rewrites = []
        for page in self.pages.values():
            if not page["links"]:
                continue
            src_old, src_new = page["id"], mapping.get(page["id"], page["id"])

            def change(target, alias, src_old=src_old, src_new=src_new):
                r = before.resolve(target, src_old)
                if not r["id"]:
                    return None
                to = mapping.get(r["id"], r["id"])
                still = after.resolve(target, src_new)["id"]
                if r["id"] not in mapping and still and P.key(still) == P.key(to):
                    return None
                tail = ("#" + r["anchor"] if r["anchor"] else "") + ("|" + alias if alias is not None else "")
                if target.startswith(":"):
                    return ":" + to + tail
                if target.startswith("+") and to.startswith(src_new + ":"):
                    return "+" + to[len(src_new) + 1:] + tail
                segs = to.split(":")
                n = max(1, len(target.split("#")[0].split(":")))
                for c in (":".join(segs[-n:]), segs[-1], to):
                    res = after.resolve(c, src_new)["id"]
                    unique = sum(k == P.key(c) or k.endswith(":" + P.key(c)) for k in keys) == 1
                    if res and P.key(res) == P.key(to) and unique:
                        return c + tail
                return ":" + to + tail

            text = P.rewrite_links(page["content"], change)
            if text != page["content"]:
                rewrites.append((src_new, text))

        new_file.parent.mkdir(parents=True, exist_ok=True)
        if has_dir:
            os.rename(old_dir, new_dir)
        if has_file:
            try:
                os.rename(old_file, new_file)
            except OSError:
                if has_dir:
                    os.rename(new_dir, old_dir)
                raise
        for i, text in rewrites:
            atomic_write(self.page_path(i), text)
        self.scan()
        self._resolver = None
        if P.parent_of(old) == "Aufgaben" and P.parent_of(new) == "Aufgaben":
            self._rename_folder_marks(P.leaf_of(old), P.leaf_of(new))
        return {"moved": [list(x) for x in mapping.items()], "rewritten": [i for i, _ in rewrites]}

    # ------------------------------------------------------------ Versionsverlauf

    def _history_dir(self, i):
        return self.abs(HISTORY_DIR + "/" + i.replace(":", "/") + ".md")

    def _stamps(self, i):
        try:
            names = os.listdir(self._history_dir(i))
        except OSError:
            return []
        return sorted((int(n[:-3]) for n in names if re.fullmatch(r"\d{10,}\.md", n)), reverse=True)

    def snapshot(self, i, text, force=False):
        if not text.strip() or len(text) > 2_000_000:
            return
        try:
            stamps, folder, now = self._stamps(i), self._history_dir(i), int(time.time() * 1000)
            if stamps:
                if not force and now - stamps[0] < MIN_GAP * 1000:
                    return
                if (folder / f"{stamps[0]}.md").read_text("utf-8") == text:
                    return
                now = max(now, stamps[0] + 1)
            atomic_write(folder / f"{now}.md", text)
            for old in stamps[KEEP_VERSIONS - 1:]:
                (folder / f"{old}.md").unlink(missing_ok=True)
        except (OSError, Fail):
            pass  # Der Verlauf darf das Speichern nie verhindern

    def history_list(self, i):
        i = self.find(i) or i
        return [{"ts": t, "size": (self._history_dir(i) / f"{t}.md").stat().st_size} for t in self._stamps(i)]

    def history_read(self, i, ts):
        i = self.find(i) or i
        return (self._history_dir(i) / f"{int(ts)}.md").read_text("utf-8")

    # ------------------------------------------------------------ Inbox und Vorlagen

    def quick_capture(self, text):
        text = normalize(str(text or "")).strip()
        if not text or len(text) > 200_000:
            raise Fail("Kein Text oder Text zu lang")
        self.create_page(INBOX, INBOX_HEAD)
        cur = self.read_page(INBOX)
        base = cur["content"].rstrip("\n") + "\n"
        self.write_page(INBOX, f"{base}\n### {datetime.now():%Y-%m-%d %H:%M}\n\n{text}\n", cur["hash"])
        return {"id": INBOX, "count": len(self.inbox_items())}

    def _inbox_split(self, content):
        head, items, fence = [], [], False
        for line in content.split("\n"):
            if line.startswith("```"):
                fence = not fence
            if not fence and line.startswith("### "):
                items.append((line[4:].strip(), []))
            else:
                (items[-1][1] if items else head).append(line)
        return head, items

    def inbox_items(self):
        if not self.find(INBOX):
            return []
        _, items = self._inbox_split(self.read_page(INBOX)["content"])
        return [{"index": n, "title": t, "text": "\n".join(x).strip()} for n, (t, x) in enumerate(items)]

    def inbox_resolve(self, index, target):
        cur = self.read_page(INBOX)
        head, items = self._inbox_split(cur["content"])
        if not 0 <= index < len(items):
            raise Fail("Eintrag nicht gefunden")
        clean = P.sanitize_id(target) if target else ""
        if target:
            if not clean or P.key(clean) == P.key(INBOX):
                raise Fail("Ungültige Zielseite")
            made = self.create_page(clean)["id"]
            tgt = self.read_page(made)
            body = "\n".join(items[index][1]).strip()
            self.write_page(made, f"{tgt['content'].rstrip(chr(10))}\n\n{body}\n", tgt["hash"])
        rest = items[:index] + items[index + 1:]
        out = "\n".join(head).rstrip() + "\n" + "".join(f"\n### {t}\n" + "\n".join(x).rstrip() + "\n" for t, x in rest)
        self.write_page(INBOX, out, cur["hash"])
        return {"count": len(rest), "id": clean or None}

    def templates(self):
        out = [{"id": p["id"], "name": p["name"],
                "preview": " · ".join([x for x in p["content"].split("\n") if x.strip()][:4])[:140]}
               for p in self.pages.values() if p["parent"] == TEMPLATES]
        return sorted(out, key=lambda t: natural(t["name"]))

    def install_templates(self):
        made = []
        for name, text in STARTER_TEMPLATES.items():
            r = self.create_page(f"{TEMPLATES}:{name}", text)
            if r["created"]:
                made.append(r["id"])
        return made

    def create_from_template(self, template, new):
        tpl, clean = self.find(template), P.sanitize_id(new)
        if not tpl or P.parent_of(tpl) != TEMPLATES:
            raise Fail("Vorlage nicht gefunden")
        if not clean or self.find(clean):
            raise Fail("Der Seitenname ist leer oder schon vergeben")
        now = datetime.now()
        values = {"titel": P.leaf_of(clean), "datum": f"{now:%d.%m.%Y}", "iso": f"{now:%Y-%m-%d}",
                  "uhrzeit": f"{now:%H:%M}", "wochentag": WEEKDAYS[now.weekday()], "kalender": f"[t: {now:%d.%m.%Y}]"}
        text = re.sub(r"\{\{\s*([a-zäöü]+)\s*\}\}", lambda m: values.get(m[1].lower(), m[0]), self.read_page(tpl)["content"], flags=re.I)
        text = re.sub(r"(?m)^# .*$", lambda m: "# " + values["titel"], text, count=1)
        r = self.create_page(clean, text)
        return {"id": r["id"], "created": r["created"]}

    # ------------------------------------------------------------ Papierkorb und Anhänge

    def _rename_folder_marks(self, old, new):
        for i in list(self.pages):
            if not any(P.key(t["folder"] or "") == P.key(old) for t in self.pages[i]["tasks"]):
                continue
            disk = self._disk(i)
            lines = disk[0].split("\n")
            for t in self.pages[i]["tasks"]:
                if P.key(t["folder"] or "") == P.key(old):
                    lines[t["line"]] = P.FOLDER.sub(lambda x: f"[o: {new}]", lines[t["line"]])
            self.write_page(i, "\n".join(lines), sha(disk[0]))

    def delete_page(self, i, with_children=False):
        i = self.find(i) or i
        stamp = f"{datetime.now():%Y%m%d-%H%M%S}-{secrets.token_hex(2)}"
        trash = self.abs(f"{TRASH_DIR}/{stamp}")
        parts, did = i.split(":"), False
        file, folder = self.page_path(i), self.page_dir(i)
        for src, rel, wanted in ((file, parts[:-1] + [parts[-1] + ".md"], file.is_file()), (folder, parts, with_children and folder.is_dir())):
            if wanted:
                dest = trash.joinpath(*rel)
                dest.parent.mkdir(parents=True, exist_ok=True)
                os.rename(src, dest)
                did = True
        if not did:
            raise Fail(f"Nichts zu löschen: {i}")
        info = {"id": i, "withChildren": with_children, "deletedAt": datetime.now().isoformat()}
        atomic_write(trash / "_info.json", json.dumps(info, ensure_ascii=False))
        self.scan()
        return {"stamp": stamp}

    def _trash(self, stamp=""):
        """Papierkorb-Pfad; eine Verknüpfung dort könnte auf die eigenen Notizen zeigen."""
        for rel in (TRASH_DIR, f"{TRASH_DIR}/{stamp}"):
            if is_link(self.root.joinpath(*[s for s in rel.split("/") if s])):
                raise Fail("Der Papierkorb ist eine Verknüpfung und wird nicht angefasst.")
        return self.abs(f"{TRASH_DIR}/{stamp}")

    def list_trash(self):
        out = []
        base = self._trash()
        for folder in base.iterdir() if base.is_dir() else []:
            try:
                info = json.loads((folder / "_info.json").read_text("utf-8"))
                out.append({"stamp": folder.name, "id": info["id"], "name": P.leaf_of(info["id"]),
                            "withChildren": bool(info.get("withChildren")), "deletedAt": info.get("deletedAt", "")})
            except (OSError, ValueError, KeyError):
                pass
        return sorted(out, key=lambda x: x["deletedAt"], reverse=True)

    def restore_trash(self, stamp):
        if not re.fullmatch(r"[\w-]+", stamp or ""):
            raise Fail("Ungültiger Eintrag")
        base = self._trash(stamp)
        i = json.loads((base / "_info.json").read_text("utf-8"))["id"]
        parts = i.split(":")
        moves = [(base.joinpath(*parts[:-1], parts[-1] + ".md"), self.page_path(i)), (base.joinpath(*parts), self.page_dir(i))]
        if any(s.exists() and d.exists() for s, d in moves):
            raise Fail("Am ursprünglichen Ort existiert bereits eine Seite mit diesem Namen")
        for src, dst in moves:
            if src.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                os.rename(src, dst)
        shutil.rmtree(base, ignore_errors=True)
        self.scan()
        return {"id": i}

    def empty_trash(self):
        shutil.rmtree(self._trash(), ignore_errors=True)

    def save_attachment(self, i, filename, data):
        i = self.find(i) or i
        folder = self.page_dir(i)
        folder.mkdir(parents=True, exist_ok=True)
        stem, ext = os.path.splitext(os.path.basename(str(filename or "Datei")))
        stem, ext = P.sanitize_name(stem), re.sub(r"[^\w.]", "", ext)
        name, n = stem + ext, 2
        while (folder / name).exists():
            name, n = f"{stem} ({n}){ext}", n + 1
        (folder / name).write_bytes(data)
        link = "/".join(quote(x, safe="!'()*") for x in (P.leaf_of(i), name))
        return {"link": link, "name": name, "isImage": bool(re.search(r"\.(png|jpe?g|gif|webp|svg|bmp|avif)$", name, re.I))}

    # ------------------------------------------------------------ Auswertungen

    def backlinks(self, i):
        r, k, out = self.resolver(), P.key(i), []
        for p in self.pages.values():
            if P.key(p["id"]) == k:
                continue
            lines, seen = [], set()
            content = p["content"].split("\n")
            for link in p["links"]:
                t = r.resolve(link["target"], p["id"])["id"]
                if t and P.key(t) == k and link["line"] not in seen:
                    seen.add(link["line"])
                    text = content[link["line"]].strip()
                    if len(lines) < 3:
                        lines.append(text[:157] + "…" if len(text) > 160 else text)
            if lines:
                out.append({"id": p["id"], "name": p["name"], "contexts": lines})
        return sorted(out, key=lambda x: natural(x["id"]))

    def search(self, query, limit=80):
        words, tags, exclude, filters = [], [], [], []
        for m in re.finditer(r'(-?)"([^"]+)"|(\S+)', str(query or "")):
            if m[2] is not None:
                (exclude if m[1] else words).append(P.fold(m[2]))
                continue
            w = m[3]
            fm = re.match(r"(in|hat|datum|geändert|geaendert):(.+)$", w, re.I)
            f = self._filter(fm[1].lower(), P.fold(fm[2])) if fm else None
            if f:
                filters.append(f)
            elif re.match(r"[#@][^\s#@]+", w):
                tags.append(P.fold(w[1:]))
            elif w.lower().startswith("tag:") and len(w) > 4:
                tags.append(P.fold(w[4:]))
            elif w.startswith("-") and len(w) > 1:
                exclude.append(P.fold(w[1:]))
            else:
                words.append(P.fold(w))
        if not words and not tags and not filters:
            return []
        results = []
        for p in self.pages.values():
            if any(not test(p) for test, _ in filters):
                continue
            own = [P.fold(t) for t in p["tags"]]
            if any(t not in own for t in tags) or any(t in p["fold"] or t in p["foldName"] for t in exclude):
                continue
            score = len(tags) * 5
            for t in words:
                in_name, count = t in p["foldName"], min(p["fold"].count(t), 10)
                if not in_name and not count:
                    break
                score += (20 if in_name else 0) + count
            else:
                score += 4 * sum(any(t in P.fold(h["text"]) for t in words) for h in p["headings"])
                results.append({"id": p["id"], "name": p["name"], "score": score, "mtimeMs": p["mtimeMs"],
                                "snippets": self._snippets(p, words, filters)})
        results.sort(key=lambda x: (-x["score"], -x["mtimeMs"]))
        return {"terms": words, "tags": tags, "results": results[:limit], "total": len(results)}

    def _snippets(self, p, words, filters):
        out = []
        if not words:
            for _, snip in filters:
                for s in snip(p) if snip else []:
                    if len(out) < 3 and all(x["line"] != s["line"] for x in out):
                        out.append({**s, "ranges": []})
            return out
        for n, line in enumerate(p["content"].split("\n")):
            f, text = P.fold(line), line.strip()
            if not text or not any(t in f for t in words):
                continue
            if len(text) > 150:
                first = min(f.find(t) for t in words if t in f) - (len(line) - len(line.lstrip()))
                start = max(0, first - 50)
                text = ("…" if start else "") + text[start:start + 150] + ("…" if start + 150 < len(line.strip()) else "")
            ranges, ft = [], P.fold(text)
            for t in words:
                for m in re.finditer(re.escape(t), ft):
                    # Die Oberfläche zählt in UTF-16-Einheiten
                    ranges.append([len(text[:x].encode("utf-16-le")) // 2 for x in m.span()])
            out.append({"line": n, "text": text, "ranges": sorted(ranges)})
            if len(out) == 3:
                break
        return out

    def _filter(self, kind, val):
        def snip(items):
            return lambda p: [{"line": x["line"], "text": x["text"].strip()[:150]} for x in items(p)][:3]

        if kind == "in":
            def test(p):
                segs = p["id"].split(":")[:-1]
                return (any(P.fold(":".join(segs[:n + 1])) == val or P.fold(s) == val for n, s in enumerate(segs))
                        or P.fold(p["id"]).startswith(val + ":") or P.fold(p["id"]) == val)
            return test, None
        if kind == "hat":
            table = {
                "aufgabe": (lambda p: p["tasks"], snip(lambda p: p["tasks"])),
                "offen": (lambda p: [t for t in p["tasks"] if not t["done"]], snip(lambda p: [t for t in p["tasks"] if not t["done"]])),
                "erledigt": (lambda p: [t for t in p["tasks"] if t["done"]], snip(lambda p: [t for t in p["tasks"] if t["done"]])),
                "link": (lambda p: p["links"], None),
                "bild": (lambda p: re.search(r"!\[[^\]]*\]\(|!\[\[", p["content"]), None),
                "datum": (lambda p: p["dates"] or [t for t in p["tasks"] if t["due"]], snip(lambda p: p["dates"])),
                "tag": (lambda p: p["tags"], None),
            }
            table["aufgaben"], table["links"] = table["aufgabe"], table["link"]
            if val not in table:
                return None
            test, s = table[val]
            return (lambda p: bool(test(p))), s
        today = date.today()
        if kind == "datum":
            days = {"heute": 0, "morgen": 1, "gestern": -1}
            if val in days:
                want = (today + timedelta(days=days[val])).isoformat()
                match = want.__eq__
            elif val in ("woche", "diese-woche"):
                lo = today - timedelta(days=today.weekday())
                hi = (lo + timedelta(days=6)).isoformat()
                match = lambda d: lo.isoformat() <= d <= hi
            elif val == "monat":
                match = lambda d: d.startswith(today.isoformat()[:7])
            elif re.fullmatch(r"\d{4}-\d{2}(-\d{2})?", val):
                match = lambda d: d.startswith(val)
            elif P.to_iso(val):
                match = P.to_iso(val).__eq__
            else:
                return None

            def hits(p):
                every = [(d["iso"], d["line"], d["text"]) for d in p["dates"]]
                every += [(t["due"], t["line"], t["text"]) for t in p["tasks"] if t["due"] and not t["done"]]
                return [{"line": line, "text": text} for iso, line, text in every if match(iso)]
            return (lambda p: bool(hits(p))), snip(hits)
        m = re.fullmatch(r"(\d{1,4})\s*t?", val)
        days = 0 if val == "heute" else 6 if val == "woche" else int(m[1]) if m else None
        if days is None:
            return None
        start = datetime.combine(today - timedelta(days=days), datetime.min.time()).timestamp() * 1000
        return (lambda p: p["mtimeMs"] >= start), None

    def orphans(self):
        r, linked = self.resolver(), set()
        for p in self.pages.values():
            for link in p["links"]:
                t = r.resolve(link["target"], p["id"])["id"]
                if t and P.key(t) != P.key(p["id"]):
                    linked |= {P.key(t), P.key(p["id"])}
        out = [{"id": p["id"], "name": p["name"], "mtimeMs": p["mtimeMs"]} for p in self.pages.values()
               if not re.match(r"(Journal|Vorlagen)(:|$)", p["id"]) and p["id"] != INBOX and P.key(p["id"]) not in linked]
        return sorted(out, key=lambda x: -x["mtimeMs"])

    def tags(self):
        out = {}
        for p in self.pages.values():
            for t in p["tags"]:
                e = out.setdefault(P.fold(t), {"tag": t, "count": 0})
                e["count"] += 1
        return sorted(out.values(), key=lambda e: (-e["count"], natural(e["tag"])))

    def tasks(self, include_done=False):
        out = [{"id": p["id"], "name": p["name"], **{k: t[k] for k in ("line", "text", "done", "due", "recur", "folder")}}
               for p in self.pages.values() for t in p["tasks"] if include_done or not t["done"]]
        return sorted(out, key=lambda t: (t["done"], t["due"] is None, t["due"] or "", natural(t["id"]), t["line"]))

    def _task_line(self, i, line, expect):
        disk = self._disk(i)
        if not disk:
            raise Fail("Seite nicht gefunden")
        lines = disk[0].split("\n")
        m = P.TASK.match(lines[line]) if 0 <= line < len(lines) else None
        if not m or (expect is not None and m[3] != expect):
            raise Fail("Die Aufgabe hat sich inzwischen geändert – Liste wird aktualisiert.")
        return lines, m, sha(disk[0])

    def move_task(self, i, line, expect, target):
        """Aufgabe in einen Ordner einsortieren; ohne Ziel wird sie wieder herausgenommen.

        Steht sie auf einer gewöhnlichen Seite, bleibt sie dort und bekommt nur den Vermerk [o: Ordner].
        Aufgaben, die in einem Ordner angelegt wurden, ziehen samt eingerückten Unterzeilen um.
        """
        lines, m, base = self._task_line(i, line, expect)
        bare = re.sub(r"[ \t]*" + P.FOLDER.pattern, "", lines[line]).rstrip()
        if not target:
            lines[line] = bare
            return self.write_page(i, "\n".join(lines), base)
        own = P.key(i).startswith("aufgaben:")
        name = P.leaf_of(P.sanitize_id(target))
        if not own and ("[" in name or "]" in name):
            raise Fail("Der Ordnername darf keine eckigen Klammern enthalten.")
        made = self.create_page(target)["id"]
        if not own:
            lines[line] = f"{bare} [o: {P.leaf_of(made)}]"
            return self.write_page(i, "\n".join(lines), base)
        if made == (self.find(i) or i):
            return {"ok": True}
        lines[line] = bare
        width = lambda s: len(s) - len(s.lstrip())
        end = line + 1
        while end < len(lines) and lines[end].strip() and width(lines[end]) > width(lines[line]):
            end += 1
        block = [x[width(lines[line]):] for x in lines[line:end]]
        old = self._disk(made)[0]
        head = old.rstrip()
        sep = "\n" if P.TASK.match(head.split("\n")[-1]) else "\n\n"
        # erst ans Ziel schreiben, dann entfernen: so geht nie etwas verloren
        if not self.write_page(made, head + sep + "\n".join(block) + "\n", sha(old)).get("ok"):
            raise Fail("Die Zielseite hat sich inzwischen geändert.")
        return self.write_page(i, "\n".join(lines[:line] + lines[end:]), base)

    def toggle_task(self, i, line, expect):
        lines, m, base = self._task_line(i, line, expect)
        advanced = P.recur_advance(lines[line], date.today().isoformat())
        if advanced:
            lines[line], due = advanced
            return {**self.write_page(i, "\n".join(lines), base), "recurred": True, "due": due}
        lines[line] = re.sub(r"\[( |x|X)\]", "[x]" if m[2] == " " else "[ ]", lines[line], count=1)
        return self.write_page(i, "\n".join(lines), base)

    def set_task_due(self, i, line, expect, due):
        lines, _, base = self._task_line(i, line, expect)
        text = re.sub(r"\s*(?:" + P.MARK.pattern + ")", "", lines[line]) if P.TASK.match(lines[line]) else lines[line]
        if due:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", due) or not P.to_iso(due):
                raise Fail("Ungültiges Datum")
            text = text.rstrip() + f" [d: {due}]"
        lines[line] = text
        return self.write_page(i, "\n".join(lines), base)

    def set_task_text(self, i, line, expect, text):
        """Wortlaut ändern; ein gesetztes Datum bleibt erhalten."""
        lines, m, base = self._task_line(i, line, expect)
        mark = P.MARK.pattern
        clean = re.sub(r"\s+", " ", P.FOLDER.sub("", P.SIZE.sub("", re.sub(mark, "", str(text or ""))))).strip()
        if not clean:
            raise Fail("Leerer Aufgabentext")
        lines[line] = lines[line][:m.start(3)] + " ".join([clean, *[x.group(0) for x in P.SIZE.finditer(m[3])], *[x.group(0) for x in P.FOLDER.finditer(m[3])], *re.findall(mark, m[3])])
        return self.write_page(i, "\n".join(lines), base)

    def set_task_size(self, i, line, expect, size):
        """Größe klein, mittel oder groß; leer entfernt sie."""
        lines, m, base = self._task_line(i, line, expect)
        if size not in ("", "klein", "mittel", "groß"):
            raise Fail("Unbekannte Größe")
        text = re.sub(r"\s*" + P.SIZE.pattern, "", lines[line]).rstrip()
        lines[line] = f"{text} [g: {size}]" if size else text
        return self.write_page(i, "\n".join(lines), base)

    # ------------------------------------------------------------ Journal

    def journal_days(self, year, month):
        prefix, iso = f"Journal:{year}:{month:02d}:", f"{year}-{month:02d}-"
        days = set()
        for p in self.pages.values():
            if p["id"].startswith(prefix) and p["id"][len(prefix):].isdigit():
                days.add(int(p["id"][len(prefix):]))
            days |= {int(d["iso"][8:]) for d in p["dates"] if d["iso"].startswith(iso)}
            days |= {int(t["due"][8:]) for t in p["tasks"] if t["due"] and not t["done"] and t["due"].startswith(iso)}
        return sorted(days)

    def day_entries(self, iso):
        jid, entries = "Journal:" + iso.replace("-", ":"), []
        for p in self.pages.values():
            on_day = p["id"].startswith("Journal:")
            if not on_day:
                entries += [{"kind": "date", "id": p["id"], "name": p["name"], "line": d["line"], "text": d["text"]}
                            for d in p["dates"] if d["iso"] == iso and not any(t["line"] == d["line"] for t in p["tasks"])]
            for t in p["tasks"]:
                if t["due"] == iso:
                    text = P.FOLDER.sub("", P.SIZE.sub("", P.MARK.sub("", t["text"]))).strip()
                    entries.append({"kind": "task", "id": p["id"], "name": p["name"], "line": t["line"], "text": text,
                                    "done": t["done"], "rawText": t["text"], "onDayPage": on_day})
        entries.sort(key=lambda e: (natural(e["id"]), e["line"]))
        return {"iso": iso, "journalId": jid if jid in self.pages else None, "entries": entries}

    def ensure_journal(self, year, month, day):
        d = date(year, month, day)
        title = f"{WEEKDAYS[d.weekday()]}, {day}. {MONTHS[month - 1]} {year}"
        return self.create_page(f"Journal:{year}:{month:02d}:{day:02d}", f"# {title}\n\n")

    def add_day_task(self, iso, text):
        return self.add_task(self.ensure_journal(*map(int, iso.split("-")))["id"], text)

    def add_task(self, i, text):
        """Aufgabe ans Ende einer Seite schreiben; die Seite entsteht bei Bedarf."""
        clean = re.sub(r"\s+", " ", str(text or "")).strip()
        if not clean:
            raise Fail("Leerer Aufgabentext")
        made = self.create_page(i)["id"]
        old = self._disk(made)[0]
        base = old.rstrip()
        sep = "\n" if P.TASK.match(base.split("\n")[-1]) else "\n\n"
        return self.write_page(made, f"{base}{sep}- [ ] {clean}\n", sha(old))

    def sync_conflicts(self):
        patterns = [r"(.+?) \(\d+\)", r"(.+?) \([^)]*(?:conflict|Konflikt)[^)]*\)", r"(.+?)-[A-Z0-9]+(?:-[A-Z0-9]+)+"]
        out = []
        for i in self.pages:
            for pattern in patterns:
                m = re.fullmatch(pattern, P.leaf_of(i), re.I if "conflict" in pattern else 0)
                if m:
                    base = self.find((P.parent_of(i) + ":" if P.parent_of(i) else "") + m[1])
                    if base:
                        out.append({"id": i, "baseId": base})
                        break
        return out
