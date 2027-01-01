"""Lokaler Server (nur 127.0.0.1) und alle Aufrufe der Oberfläche."""
import base64
import ctypes
import html
import http.server
import json
import mimetypes
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import shutil
import webbrowser
from datetime import date
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__, importers, md, office, updates
from . import parse as P
from .notebook import BOARD_DIR, Fail, Notebook, atomic_write

PACKAGE = Path(__file__).resolve().parent
WEB = PACKAGE / "web"
MAX_BODY = 80_000_000
IDLE_EXIT = 600
PROVIDERS = (("OneDrive", r"^OneDrive"), ("Google Drive", r"^(Google ?Drive|Meine Ablage|My Drive|Mein Laufwerk)"), ("Dropbox", r"^Dropbox"),
             ("Nextcloud", r"^Nextcloud"), ("iCloud Drive", r"^iCloud ?Drive"))
# Nur diese Arten werden direkt geöffnet, sonst wird der Ordner gezeigt
OPENABLE = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "tif", "tiff", "heic", "pdf", "txt", "md", "markdown", "rtf",
            "docx", "xlsx", "pptx", "odt", "ods", "odp", "mp3", "wav", "ogg", "m4a", "flac", "mp4", "webm", "mov", "mkv"}
PERSONAL = {"documents", "dokumente", "desktop", "downloads", "pictures", "bilder", "music", "musik", "videos", "appdata"}
INLINE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/avif", "image/svg+xml", "application/pdf", "audio/mpeg", "audio/wav", "video/mp4"}
DEFAULTS = {"theme": "system", "view": "live", "panel": True, "panelTab": "links", "sidebarTab": "pages", "sidebarWidth": 280,
            "fontSize": 15, "accent": "", "recent": [], "lastNotebook": None, "lang": "de"}
PROTECTED = {"recent", "lastNotebook"}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; "
       "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def detect_provider(root):
    for part in Path(root).parts:
        for name, pattern in PROVIDERS:
            if re.match(pattern, part, re.I):
                return name
    return None


def too_broad(root):
    """Laufwerk, Benutzerordner oder ein Sammelordner wie „Dokumente“: nie ein Notizbuch."""
    root, home = Path(root).resolve(), Path.home().resolve()
    if root == Path(root.anchor) or root == home or root in home.parents:
        return True
    cloud = lambda p: p.parent == home and bool(detect_provider(p.name))
    return cloud(root) or (root.name.lower() in PERSONAL and (root.parent == home or cloud(root.parent)))


def data_home():
    if os.environ.get("LACUNA_NOTES_HOME"):
        return Path(os.environ["LACUNA_NOTES_HOME"])
    base = os.environ.get("APPDATA") or os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
    return Path(base) / "LacunaNotes"


def native_dialog(kind, title, exts=(), multi=False, name=""):
    """Dateiauswahl des Betriebssystems, in einem eigenen Prozess (tkinter verträgt keine Nebenthreads)."""
    code = (
        "import json,sys,tkinter as tk\nfrom tkinter import filedialog as f\n"
        "kind,title,exts,multi,name=json.loads(sys.argv[1])\nr=tk.Tk();r.withdraw();r.attributes('-topmost',True)\n"
        "types=[('Dateien',' '.join('*.'+e for e in exts)),('Alle Dateien','*.*')] if exts else []\n"
        "if kind=='folder': out=[f.askdirectory(title=title,parent=r)]\n"
        "elif kind=='save': out=[f.asksaveasfilename(title=title,parent=r,initialfile=name,defaultextension='.'+exts[0],filetypes=types)]\n"
        "elif multi: out=list(f.askopenfilenames(title=title,parent=r,filetypes=types))\n"
        "else: out=[f.askopenfilename(title=title,parent=r,filetypes=types)]\n"
        "sys.stdout.buffer.write(json.dumps([x for x in out if x]).encode())\n"
    )
    proc = subprocess.run([sys.executable, "-I", "-c", code, json.dumps([kind, title, list(exts), multi, name])], capture_output=True)
    if proc.returncode:
        raise Fail("Der Auswahldialog konnte nicht geöffnet werden.")
    return json.loads(proc.stdout or b"[]")


def recycle(path):
    failed = Fail("Der Ordner konnte nicht in den Papierkorb verschoben werden.")
    if sys.platform == "darwin":
        trash = Path.home() / ".Trash"
        target = trash / Path(path).name
        if target.exists():
            target = trash / f"{Path(path).name} {datetime.now():%Y%m%d-%H%M%S}"
        try:
            os.rename(path, target)  # nur umbenennen: nie kopieren und dann löschen
        except OSError:
            raise failed
        return
    if os.name != "nt":
        gio = shutil.which("gio")
        if not gio or subprocess.run([gio, "trash", "--", str(path)], capture_output=True).returncode:
            raise failed
        return

    class Op(ctypes.Structure):
        _fields_ = [("hwnd", ctypes.c_void_p), ("func", ctypes.c_uint), ("src", ctypes.c_wchar_p), ("dst", ctypes.c_wchar_p),
                    ("flags", ctypes.c_ushort), ("aborted", ctypes.c_int), ("maps", ctypes.c_void_p), ("title", ctypes.c_wchar_p)]

    # löschen, rückgängig machbar, ohne Rückfrage, aber warnen, falls endgültig gelöscht würde
    op = Op(None, 3, str(path) + "\0", None, 0x40 | 0x10 | 0x4 | 0x4000, 0, None, None)
    if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)) or op.aborted:
        raise failed


def open_path(path):
    if os.name == "nt":
        os.startfile(path)
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(path)])


class App:
    def __init__(self, home=None, dialog=native_dialog):
        self.home = Path(home) if home else data_home()
        self.settings_file = self.home / "settings.json"
        self.settings = dict(DEFAULTS)
        try:
            self.settings.update(json.loads(self.settings_file.read_text("utf-8")))
        except (OSError, ValueError):
            pass
        self.nb = None
        self.dialog = dialog
        self.lock = threading.RLock()
        self.token = secrets.token_urlsafe(24)
        self.ticket = secrets.token_urlsafe(24)  # steht in der Startadresse und gilt nur einmal
        # eigener Name je Start: Cookies gelten je Name, nicht je Port
        self.host = f"ln-{secrets.token_hex(8)}.localhost"
        self.last_scan = 0.0
        self.last_request = time.time()

    def save_settings(self):
        atomic_write(self.settings_file, json.dumps(self.settings, ensure_ascii=False, indent=2))

    def info(self):
        if not self.nb:
            return None
        return {"root": str(self.nb.root), "name": self.nb.name, "provider": detect_provider(self.nb.root), "warning": None, "direct": False}

    def open_notebook(self, root):
        if too_broad(root):
            raise Fail("Dieser Ordner ist zu allgemein. Bitte einen eigenen Unterordner für das Notizbuch wählen.")
        self.nb = Notebook.open(root)
        info = self.info()
        recent = [r for r in self.settings["recent"] if r["root"] != info["root"]]
        self.settings["recent"] = [{"root": info["root"], "name": info["name"]}] + recent[:9]
        self.settings["lastNotebook"] = info["root"]
        self.save_settings()
        return info

    def start(self, notebook=None):
        """Sofort mit einem Notizbuch starten; gibt es keins, wird Dokumente/Lacuna Notes angelegt."""
        root = notebook or self.settings.get("lastNotebook")
        if not root or not Path(root).is_dir():
            root = Path.home() / "Documents" / "Lacuna Notes"
        try:
            if not Notebook.is_notebook(root):
                Notebook.create(root, Path(root).name)
            self.open_notebook(root)
        except (OSError, Fail) as e:
            print(f"Notizbuch konnte nicht geöffnet werden: {e}", file=sys.stderr)

    def need(self):
        if not self.nb:
            raise Fail("Kein Notizbuch geöffnet")
        return self.nb

    def changes(self):
        """Änderungen von außen (Sync, anderes Programm), höchstens alle drei Sekunden geprüft."""
        if not self.nb or time.time() - self.last_scan < 3:
            return None
        self.last_scan = time.time()
        diff = self.nb.scan()
        return diff if any(diff.values()) else None

    # ------------------------------------------------------------ Aufrufe

    def call(self, channel, arg=None):
        handler = getattr(self, "c_" + re.sub(r"[^a-z]", "_", channel.lower()), None)
        if not handler:
            raise Fail("Unbekannter Aufruf: " + channel)
        if channel.startswith("dialog:") or channel == "export:notebook":
            return handler(arg)  # wartet auf den Nutzer, darf nichts blockieren
        with self.lock:
            return handler(arg)

    def c_state_get(self, _):
        self.settings["recent"] = [r for r in self.settings["recent"] if Path(r["root"]).is_dir()]
        return {"settings": self.settings, "notebook": self.info(), "platform": {"nt": "win32"}.get(os.name, "linux"), "version": __version__}

    def c_settings_set(self, patch):
        if not isinstance(patch, dict):
            raise Fail("Ungültige Einstellungen")
        self.settings.update({k: v for k, v in patch.items() if k in DEFAULTS and k not in PROTECTED or k in ("lastPage", "expandedByNb")})
        self.save_settings()
        return self.settings

    def c_nb_suggest(self, _):
        home, out = Path.home(), []
        for p in sorted(home.iterdir()) if home.is_dir() else []:
            if p.is_dir() and (detect_provider(p.name) or p.name in ("Documents", "Dokumente")):
                out.append({"path": str(p), "label": detect_provider(p.name) or p.name, "provider": detect_provider(p.name)})
        return {"folders": out, "home": str(home)}

    def c_nb_open(self, root):
        if not Path(str(root)).is_dir():
            raise Fail("Diesen Ordner gibt es nicht.")
        return self.open_notebook(root)

    def c_nb_opendialog(self, _):
        picked = self.dialog("folder", "Notizbuch-Ordner öffnen")
        return self.call("nb:open", picked[0]) if picked else None

    c_nb_openDialog = c_nb_opendialog

    def c_nb_create(self, a):
        name = str(a.get("name") or "").strip()
        if not name or not a.get("location"):
            raise Fail("Bitte Name und Speicherort angeben")
        root = Path(a["location"]) / P.sanitize_name(name)
        if too_broad(root):
            raise Fail("Bitte einen anderen Namen oder Speicherort wählen.")
        if root.exists() and any(root.iterdir()) and not Notebook.is_notebook(root):
            raise Fail(f"Der Ordner „{root}“ existiert bereits und ist nicht leer")
        Notebook.create(root, name)
        return self.open_notebook(root)

    def c_nb_delete(self, a):
        root, mode = a.get("root"), a.get("mode")
        if not root or not Notebook.is_notebook(root):
            raise Fail("Das ist kein Lacuna-Notes-Notizbuch – es wird nichts gelöscht.")
        if mode not in ("forget", "trash"):
            raise Fail("Ungültige Auswahl")
        known = {r["root"] for r in self.settings["recent"]}
        if root not in known:
            raise Fail("Nur bekannte Notizbücher können gelöscht werden.")
        was_open = bool(self.nb) and str(self.nb.root) == root
        if mode == "trash":
            if too_broad(root):
                raise Fail("Dieser Ordner ist zu allgemein und wird nicht gelöscht. Er lässt sich nur aus der Liste entfernen.")
            recycle(Path(root))
        if was_open:
            self.nb = None
        self.settings["recent"] = [r for r in self.settings["recent"] if r["root"] != root]
        if self.settings.get("lastNotebook") == root:
            self.settings["lastNotebook"] = None
        self.save_settings()
        return {"closed": was_open}

    def c_dialog_folder(self, title):
        picked = self.dialog("folder", title or "Ordner wählen")
        return picked[0] if picked else None

    def c_dialog_pick(self, a):
        return self.dialog("folder" if a.get("kind") == "folder" else "file", a.get("title") or "Auswählen",
                           [e for e in a.get("exts") or [] if re.fullmatch(r"\w+", e)], bool(a.get("multi")))

    def c_idx_list(self, _):
        return self.need().list()

    def c_idx_tree(self, _):
        return self.need().tree()

    def c_idx_rescan(self, _):
        return self.need().scan()

    def c_page_read(self, i):
        return self.need().read_page(i)

    def c_page_write(self, a):
        return self.need().write_page(a["id"], a["content"], a.get("baseHash"), bool(a.get("force")))

    def c_page_create(self, a):
        return self.need().create_page(a["id"], a.get("content"))

    def c_page_openlink(self, a):
        return self.need().open_link(a["target"], a.get("from"))

    def c_page_move(self, a):
        return self.need().move_page(a["from"], a["to"])

    def c_page_delete(self, a):
        return self.need().delete_page(a["id"], bool(a.get("withChildren")))

    def c_page_backlinks(self, i):
        return self.need().backlinks(i)

    def c_page_toggletask(self, a):
        return self.need().toggle_task(a["id"], a["line"], a.get("text"))

    def c_page_history(self, i):
        return self.need().history_list(i)

    def c_page_historyread(self, a):
        return self.need().history_read(a["id"], a["ts"])

    def c_page_conflictcopy(self, a):
        return self.need().conflict_copy(a["id"], a["content"])

    def c_page_path(self, i):
        return str(self.need().page_path(i))

    def c_page_reveal(self, i):
        path = self.need().page_path(i)
        if os.name == "nt" and path.is_file():
            subprocess.Popen(["explorer", "/select,", str(path)])
        else:
            open_path(path.parent if path.parent.is_dir() else self.nb.root)

    def c_open_root(self, _):
        if self.nb:
            open_path(self.nb.root)

    def c_open_file(self, rel):
        path = self.need().abs(rel)
        if not path.is_file():
            raise Fail("Datei nicht gefunden")
        open_path(path if path.resolve().suffix.lower()[1:] in OPENABLE and path.suffix.lower()[1:] in OPENABLE else path.parent)

    def c_search_query(self, query):
        return self.need().search(query)

    def c_tags_list(self, _):
        return self.need().tags()

    def c_tasks_list(self, a):
        return self.need().tasks(bool((a or {}).get("includeDone")))

    def c_journal_month(self, a):
        return self.need().journal_days(a["year"], a["month"])

    def c_journal_day(self, a):
        return self.need().day_entries(a["iso"])

    def c_journal_ensure(self, a):
        return self.need().ensure_journal(a["year"], a["month"], a["day"])

    def c_journal_addtask(self, a):
        return self.need().add_day_task(a["iso"], a["text"])

    def c_task_add(self, a):
        return self.need().add_task(a["id"], a.get("text"))

    def c_task_setsize(self, a):
        return self.need().set_task_size(a["id"], a["line"], a.get("text"), a.get("size") or "")

    def c_task_move(self, a):
        return self.need().move_task(a["id"], a["line"], a.get("text"), a["target"])

    def c_task_setdue(self, a):
        return self.need().set_task_due(a["id"], a["line"], a.get("text"), a.get("due"))

    def c_task_settext(self, a):
        return self.need().set_task_text(a["id"], a["line"], a.get("text"), a.get("value"))

    def c_update_check(self, _):
        return updates.check()

    def c_update_open(self, _):
        webbrowser.open(updates.PAGE)  # feste Adresse, nichts aus der Oberfläche
        return True

    def c_help_manual(self, _):
        lang = "en" if self.settings.get("lang") == "en" else "de"
        return (PACKAGE / f"help.{lang}.md").read_text("utf-8")

    def c_sync_conflicts(self, _):
        return self.need().sync_conflicts()

    def c_gdrive_status(self, _):
        return {"configured": False, "connected": False, "enabled": False, "state": "off", "last": None, "error": None, "info": self.info()}

    def c_attach_save(self, a):
        return self.need().save_attachment(a["id"], a["name"], base64.b64decode(a["data"]))

    def c_trash_list(self, _):
        return self.need().list_trash()

    def c_trash_restore(self, stamp):
        return self.need().restore_trash(stamp)

    def c_trash_empty(self, _):
        self.need().empty_trash()

    def c_tpl_list(self, _):
        return self.need().templates()

    def c_tpl_install(self, _):
        return self.need().install_templates()

    def c_tpl_create(self, a):
        return self.need().create_from_template(a["template"], a["name"])

    def c_orphans_list(self, _):
        return self.need().orphans()

    def c_inbox_list(self, _):
        return self.need().inbox_items()

    def c_inbox_resolve(self, a):
        return self.need().inbox_resolve(int(a["index"]), a.get("target") or "")

    def c_inbox_capture(self, text):
        return self.need().quick_capture(text)

    def c_import_list(self, _):
        return [{k: v for k, v in s.items() if k != "pageExts"} for s in importers.SOURCES]

    def c_import_preview(self, a):
        return importers.preview(a["type"], a["paths"])

    def c_import_run(self, a):
        target = a.get("target") or {}
        if target.get("mode") == "new":
            name = str(target.get("name") or "").strip()
            if not name or not target.get("location"):
                raise Fail("Bitte Name und Speicherort angeben")
            dest = Path(target["location"]) / P.sanitize_name(name)
            res = importers.run(a["type"], a["paths"], "new", dest, name=name)
            return {"info": self.open_notebook(dest), "stats": res["stats"]}
        nb = self.need()
        res = importers.run(a["type"], a["paths"], "current", nb.root, namespace=target.get("namespace"))
        nb.scan()
        return res

    # ------------------------------------------------------------ Export

    def asset_loader(self):
        def load(src):
            try:
                if re.match(r"[a-z][a-z0-9+.-]*:", src, re.I):
                    return None
                path = self.nb.abs(unquote(src.split("#")[0].split("?")[0]))
                return path.read_bytes() if path.is_file() and path.suffix.lower() != ".md" else None
            except (OSError, Fail):
                return None
        return load

    def c_export_notebook(self, a):
        fmt = a.get("format")
        nb = self.need()
        if fmt == "pdf":
            return {"url": "/print"}
        if fmt not in ("docx", "odt"):
            raise Fail("Unbekanntes Exportformat")
        picked = self.dialog("save", "Alle Notizen exportieren", [fmt], name=f"{P.sanitize_name(nb.name)}.{fmt}")
        if not picked:
            return None
        with self.lock:
            nb.scan()
            blocks = [{"t": "h", "level": 1, "c": [{"text": nb.name}]}] + md.export_sections(nb)
            writer = office.write_docx if fmt == "docx" else office.write_odt
            atomic_write(picked[0], writer(blocks, nb.name, self.asset_loader()))
        return {"path": picked[0], "pages": md.exported_count(nb)}

    def print_page(self):
        nb = self.need()
        with self.lock:
            nb.scan()

            def url(src):
                if re.match(r"(data:image/|blob:)", src, re.I):
                    return src
                return None if re.match(r"[a-z][a-z0-9+.-]*:", src, re.I) else "/asset/" + src

            body = md.to_html(md.export_sections(nb), url)
        return (f'<!doctype html><html lang="de"><meta charset="utf-8"><title>{html.escape(nb.name)}</title><link rel="stylesheet" href="/print.css">'
                f'<div class="bar"><button id="print">Drucken / Als PDF speichern</button></div><h1 class="title">{html.escape(nb.name)}</h1>'
                f'<p class="meta">{md.exported_count(nb)} Seiten · {date.today():%d.%m.%Y}</p>{body}<script src="/print.js"></script>')

    # ------------------------------------------------------------ Boards

    def board_path(self, name):
        clean = P.sanitize_name(name)
        return self.need().abs(f"{BOARD_DIR}/{clean}.board.json")

    def c_board_list(self, _):
        folder = self.need().abs(BOARD_DIR)
        return sorted((p.name[:-11] for p in folder.glob("*.board.json")), key=str.lower) if folder.is_dir() else []

    def c_board_read(self, name):
        path = self.board_path(name)
        if not path.is_file():
            return {"cards": [], "links": [], "hash": None}
        raw = path.read_text("utf-8")
        cards, links = clean_board(json.loads(raw))
        return {"cards": cards, "links": links, "hash": P_hash(raw)}

    def c_open_external(self, url):
        """Nur Webadressen, im Standardbrowser des Rechners."""
        if not re.fullmatch(r"(?i)https?://[^\s\"<>\\]+", str(url or "")):
            raise Fail("Diese Adresse wird nicht geöffnet.")
        webbrowser.open(url)
        return {"ok": True}

    def c_board_delete(self, name):
        """In den Papierkorb, nicht endgültig."""
        path = self.board_path(name)
        if not path.is_file():
            return {"ok": False}
        folder = self.need()._trash("boards")
        folder.mkdir(parents=True, exist_ok=True)
        os.replace(path, folder / f"{datetime.now():%Y%m%d-%H%M%S}-{path.name}")
        return {"ok": True}

    def c_board_write(self, a):
        path = self.board_path(a["name"])
        current = P_hash(path.read_text("utf-8")) if path.is_file() else None
        if current != a.get("baseHash"):
            raise Fail("Das Board wurde außerhalb geändert. Bitte neu öffnen.")
        raw = json.dumps({"cards": a["cards"], "links": a["links"]}, ensure_ascii=False, indent=1)
        atomic_write(path, raw)
        return {"hash": P_hash(raw)}


def clean_board(data):
    """Board-Dateien können von außen kommen: nur Bekanntes mit passendem Typ übernehmen."""
    data = data if isinstance(data, dict) else {}
    number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and -1e6 < v < 1e6
    cards = []
    for c in data.get("cards") if isinstance(data.get("cards"), list) else []:
        if not (isinstance(c, dict) and isinstance(c.get("id"), str) and number(c.get("x")) and number(c.get("y"))):
            continue
        out = {"id": c["id"], "x": c["x"], "y": c["y"], "text": c["text"] if isinstance(c.get("text"), str) else ""}
        out.update({k: c[k] for k in ("w", "h", "tone") if number(c.get(k))})
        if c.get("kind") == "column":
            out["kind"] = "column"
        if isinstance(c.get("color"), str) and re.fullmatch(r"[a-z]{0,20}", c["color"]):
            out["color"] = c["color"]
        if c.get("size") in ("klein", "mittel", "groß"):
            out["size"] = c["size"]
        if c.get("alone") is True:
            out["alone"] = True
        t = c.get("task")
        if isinstance(t, dict) and isinstance(t.get("page"), str) and isinstance(t.get("core"), str) and number(t.get("line")):
            out["task"] = {"page": t["page"], "line": t["line"], "core": t["core"]}
        cards.append(out)
    ids = {c["id"] for c in cards}
    links = [{"from": l["from"], "to": l["to"], **({"cut": True} if l.get("cut") is True else {})}
             for l in (data.get("links") if isinstance(data.get("links"), list) else [])
             if isinstance(l, dict) and l.get("from") in ids and l.get("to") in ids]
    return cards, links


def P_hash(text):
    from .notebook import sha
    return sha(text.replace("\r\n", "\n"))


class Handler(http.server.BaseHTTPRequestHandler):
    app = None
    server_version = "LacunaNotes"
    timeout = 30
    sys_version = ""

    def log_message(self, *args):
        pass

    def reply(self, status, body=b"", kind="text/plain; charset=utf-8", headers=()):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        headers = dict(headers)
        headers.setdefault("Content-Security-Policy", CSP)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, data, status=200):
        self.reply(status, json.dumps(data, ensure_ascii=False).encode("utf-8", "replace"), "application/json; charset=utf-8")

    def allowed_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") == f"{self.app.host}:{port}"

    def signed_in(self):
        name = f"ln{self.server.server_address[1]}="
        for part in (self.headers.get("Cookie") or "").split(";"):
            if part.strip().startswith(name):
                return secrets.compare_digest(part.strip()[len(name):], self.app.token)
        return False

    def do_GET(self):
        url = urlparse(self.path)
        if not self.allowed_host():
            return self.reply(403, b"Unzulaessiger Host")
        token = parse_qs(url.query).get("t", [""])[0]
        if url.path == "/" and token and self.app.ticket and secrets.compare_digest(token, self.app.ticket):
            self.app.ticket = None
            cookie = f"ln{self.server.server_address[1]}={self.app.token}; HttpOnly; SameSite=Strict; Path=/"
            return self.reply(303, headers={"Location": "/", "Set-Cookie": cookie})
        if not self.signed_in():
            return self.reply(403, "Bitte Lacuna Notes über das Programm öffnen.".encode())
        self.app.last_request = time.time()
        try:
            if url.path == "/print":
                return self.reply(200, self.app.print_page().encode("utf-8", "replace"), "text/html; charset=utf-8")
            if url.path.startswith("/asset/"):
                return self.asset(url.path[7:])
            rel = "index.html" if url.path == "/" else unquote(url.path[1:])
            if "\\" in rel or ":" in rel or rel.startswith("/") or ".." in rel.split("/"):
                return self.reply(404, b"nicht gefunden")
            path = (WEB / rel).resolve()
            if WEB not in path.parents or not path.is_file():
                return self.reply(404, b"nicht gefunden")
            kind = {".js": "text/javascript", ".css": "text/css", ".html": "text/html"}.get(path.suffix) or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            return self.reply(200, path.read_bytes(), kind + "; charset=utf-8" if kind.startswith("text/") else kind)
        except (Fail, OSError) as e:
            return self.reply(404, str(e).encode())

    def asset(self, rel):
        with self.app.lock:
            path = self.app.need().abs("/".join(unquote(s) for s in rel.split("/")))
        if not path.is_file() or any(p.startswith(".") for p in path.relative_to(self.app.nb.root).parts):
            return self.reply(404, b"nicht gefunden")
        kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        # Anhänge können aus fremden Quellen stammen: nie als Seite ausführen
        headers = {"Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'"}
        if kind == "application/pdf":
            headers = {"Content-Security-Policy": "default-src 'none'"}
        if kind not in INLINE_TYPES:
            kind, headers["Content-Disposition"] = "application/octet-stream", "attachment"
        return self.reply(200, path.read_bytes(), kind, headers)

    def do_POST(self):
        port = self.server.server_address[1]
        origin = self.headers.get("Origin")
        if (not self.allowed_host() or not self.signed_in() or self.headers.get("X-Lacuna") != "1"
                or origin not in (None, f"http://{self.app.host}:{port}")):
            return self.reply(403, b"abgelehnt")
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 <= length <= MAX_BODY:
            return self.reply(413, b"zu gross")
        self.app.last_request = time.time()
        try:
            body = json.loads(self.rfile.read(length) or b"null")
            if self.path == "/api/events":
                with self.app.lock:
                    return self.json({"ok": True, "data": self.app.changes()})
            if not self.path.startswith("/api/"):
                return self.reply(404)
            return self.json({"ok": True, "data": self.app.call(self.path[5:], body)})
        except Fail as e:
            return self.json({"ok": False, "error": str(e)})
        except Exception as e:  # die Oberfläche soll jeden Fehler sehen, nicht nur eine tote Verbindung
            print(f"{self.path}: {type(e).__name__}: {e}", file=sys.stderr)
            return self.json({"ok": False, "error": f"Unerwarteter Fehler: {e}"})


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # sonst kann ein zweites Programm denselben Port belegen

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(app, port=0):
    handler = type("Bound", (Handler,), {"app": app})
    return Server(("127.0.0.1", port), handler)


def open_window(url):
    """In Chrome oder Chromium als eigenes Fenster ohne Adresszeile, sonst im Standardbrowser."""
    from . import winicon
    candidates = [shutil.which(n) for n in ("google-chrome", "google-chrome-stable", "chrome", "chromium", "chromium-browser")]
    if sys.platform == "darwin":
        for apps in (Path("/Applications"), Path.home() / "Applications"):
            candidates += [str(apps / f"{n}.app" / "Contents" / "MacOS" / n) for n in ("Google Chrome", "Chromium")]
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)"), os.environ.get("LOCALAPPDATA")):
        if base:
            candidates += [os.path.join(base, *p, "Application", "chrome.exe") for p in (("Google", "Chrome"), ("Chromium",))]
    for exe in candidates:
        if exe and os.path.isfile(exe):
            winicon.apply()
            subprocess.Popen([exe, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
    webbrowser.open(url)


def main(argv=None):
    import argparse
    parser = argparse.ArgumentParser(prog="lacuna-notes", description="Lacuna Notes: Wiki-Notizbuch im eigenen Ordner")
    parser.add_argument("notebook", nargs="?", help="Notizbuch-Ordner")
    parser.add_argument("--install-shortcuts", action="store_true", help="Verknüpfungen in Startmenü und Desktop anlegen")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-window", action="store_true", help="nur den Server starten und die Adresse ausgeben")
    args = parser.parse_args(argv)
    if args.install_shortcuts:
        from . import shortcuts
        for path in shortcuts.create():
            print("Angelegt / created:", path)
        return
    app = App()
    app.start(args.notebook)
    server = make_server(app, args.port)
    url = f"http://{app.host}:{server.server_address[1]}/?t={app.ticket}"

    def watch():
        while time.time() - app.last_request < IDLE_EXIT:
            time.sleep(15)
        server.shutdown()

    if args.no_window:
        print(url, flush=True)
    else:
        open_window(url)
        threading.Thread(target=watch, daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
