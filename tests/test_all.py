import json
import os
import re
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import zipfile
import io
from pathlib import Path
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lacuna_notes import app, importers, md, office  # noqa: E402
from lacuna_notes import parse as P  # noqa: E402
from lacuna_notes.notebook import Fail, Notebook  # noqa: E402

SAMPLE = """# Titel

Ein Absatz mit **fett**, *kursiv*, ~~weg~~, `code` und [Link](https://example.org/a_b).

## Liste

- erstens
- zweitens
    - tiefer
- [ ] offen
- [x] fertig

1. eins
2. zwei

> Ein Zitat

```
x = 1
  y = [2]
```

---

| A | B |
| --- | --- |
| 1 | a \\| b |

Größe 3 \\* 4, a_b und \\[Klammern\\].
"""
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000" "1f15c4890000000d4944415478da63fcffff3f0300080002fe" "a72d0d0a0000000049454e44ae426082")


def canon(text):
    return md.write(md.parse(text))


class Markdown(unittest.TestCase):
    def test_writing_is_stable(self):
        once = canon(SAMPLE)
        self.assertEqual(once, canon(once))
        self.assertEqual(md.parse(SAMPLE), md.parse(once))

    def test_html_never_contains_script_links_or_raw_html(self):
        out = md.to_html(md.parse('[x](javascript:alert(1)) <script>alert(1)</script> ![a](x" onerror="y)'))
        self.assertNotIn("<script", out)
        self.assertNotIn('href="javascript', out)
        self.assertNotIn('" onerror', out)


class Office(unittest.TestCase):
    def roundtrip(self, write, read):
        data = write(md.parse(SAMPLE), "Test")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            self.assertIsNone(z.testzip())
            for name in z.namelist():
                if name.endswith((".xml", ".rels")):
                    ET.fromstring(z.read(name))
        blocks, _, notes = read(data)
        self.assertEqual(notes, [])
        return md.write(blocks)

    def normal(self, text):
        # Kopfzeilen von Tabellen werden im Dokument fett gesetzt
        return canon(text).replace("**A**", "A").replace("**B**", "B")

    def test_task_stays_on_page_when_filed(self):
        with tempfile.TemporaryDirectory() as tmp:
            nb = Notebook(Path(tmp))
            nb.write_page("Projekt", "# Projekt\n\n- [ ] Homepage [g: klein]\n")
            nb.scan()
            nb.move_task("Projekt", 2, None, "Aufgaben:Web")
            line = lambda: nb._disk("Projekt")[0].split("\n")[2]
            self.assertEqual(line(), "- [ ] Homepage [g: klein] [o: Web]")
            self.assertEqual([(t["id"], t["folder"]) for t in nb.tasks()], [("Projekt", "Web")])
            nb.move_page("Aufgaben:Web", "Aufgaben:Netz")
            self.assertEqual(line(), "- [ ] Homepage [g: klein] [o: Netz]")
            nb.move_task("Projekt", 2, None, "")
            self.assertEqual(line(), "- [ ] Homepage [g: klein]")

    def test_shortcuts_for_mac_and_linux(self):
        from unittest import mock

        from lacuna_notes import shortcuts
        for platform, inside, word in (("linux", "", "Exec="), ("darwin", "Contents/MacOS/LacunaNotes", "-m lacuna_notes")):
            with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"LACUNA_NOTES_SHORTCUT_DIR": tmp}), \
                    mock.patch.object(shortcuts.sys, "platform", platform):
                made = shortcuts.create()
                self.assertEqual(len(made), 2)
                for path in made:
                    self.assertIn(word, (path / inside if inside else path).read_text(encoding="utf-8"))

    def test_docx_roundtrip(self):
        self.assertEqual(self.normal(self.roundtrip(office.write_docx, office.read_docx)), self.normal(SAMPLE))

    def test_odt_roundtrip(self):
        self.assertEqual(self.normal(self.roundtrip(office.write_odt, office.read_odt)), self.normal(SAMPLE))

    def test_odt_mimetype_is_first_and_uncompressed(self):
        with zipfile.ZipFile(io.BytesIO(office.write_odt([], "x"))) as z:
            first = z.infolist()[0]
            self.assertEqual((first.filename, first.compress_type), ("mimetype", zipfile.ZIP_STORED))

    def test_images_survive(self):
        for write, read in ((office.write_docx, office.read_docx), (office.write_odt, office.read_odt)):
            data = write(md.parse("![Bild](a.png)"), "x", lambda src: PNG)
            _, images, _ = read(data)
            self.assertEqual(list(images.values()), [PNG])

    def test_header_quote_and_image_description_survive(self):
        source = md.parse("> Zitat\n\n| **A** b | C |\n| --- | --- |\n| **d** | e |\n\n| F |\n| --- |\n| g |\n")
        for kind in ("docx", "odt"):
            data = getattr(office, "write_" + kind)(source, "T", lambda s: b"")
            text = md.write(getattr(office, "read_" + kind)(data)[0])
            self.assertIn("| F |", text)          # Kopfzeile ohne zusätzliches **
            self.assertIn("| **d** | e |", text)  # fett im Rumpf bleibt
        self.assertEqual(office._paragraph("Blockzitat", [{"text": "x"}])["t"], "quoteline")

    def test_footnotes_comments_and_colours_survive(self):
        text = ('Ein <span style="color:#c00000">rotes</span> und <mark style="background:#ffff00">**markiertes**</mark> Wort[^1] hier[^k1].\n\n'
                '[^1]: Quelle A\n\n[^k1]: Kommentar von Prüfer: nachmessen\n')
        blocks = md.parse(text)
        self.assertEqual(md.write(blocks), text)
        for kind in ("docx", "odt"):
            data = getattr(office, "write_" + kind)(blocks, "T", lambda s: b"")
            self.assertEqual(md.write(getattr(office, "read_" + kind)(data)[0]), text, kind)

    def test_print_view_takes_only_colours_from_markup(self):
        html = md.to_html(md.parse('<span style="color:#c00000">a</span> <span style="color:red;position:fixed">b</span> <img src=x onerror=1>'))
        self.assertIn('data-style="color:#c00000;"', html)
        self.assertNotIn("<span style=", html)
        self.assertNotIn("<img", html)

    def test_list_styles_with_a_number_are_indented(self):
        self.assertEqual([office._style_level(x) for x in ("List Bullet", "List Bullet 2", "Aufzählungszeichen 3", "List_20_Number_20_2", "Aufzählungszeichen2", "Heading 2")], [0, 1, 2, 1, 1, 0])

    def test_dtd_is_rejected(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("content.xml", '<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')
        with self.assertRaises(ValueError):
            office.read_odt(buf.getvalue())


class Interface(unittest.TestCase):
    def test_every_command_in_the_app_is_defined(self):
        js = (Path(app.__file__).parent / "web" / "js" / "app.js").read_text("utf-8")
        used = set(re.findall(r"\b(cmd[A-Z]\w*)\b", js))
        defined = set(re.findall(r"(?:function |const )(cmd[A-Z]\w*)", js))
        self.assertEqual(used - defined, set())


class Books(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.nb = Notebook.create(self.root / "buch", "Buch", welcome=False)

    def tearDown(self):
        self.tmp.cleanup()

    def test_export_leaves_out_templates_and_journal_levels(self):
        self.nb.install_templates()
        self.nb.ensure_journal(2026, 12, 30)
        heads = [b["c"][0]["text"] for b in md.export_sections(self.nb) if b["t"] == "h"]
        self.assertEqual(heads, ["Journal", "Mittwoch, 30. Dezember 2026"])
        self.assertEqual(md.exported_count(self.nb), 1)

    def test_footnotes_of_two_pages_stay_apart_in_the_export(self):
        self.nb.write_page("A", "Eins[^1]\n\n[^1]: von A\n")
        self.nb.write_page("B", "Zwei[^1]\n\n[^1]: von B\n")
        text = md.write(md.export_sections(self.nb))
        for part in ("Eins[^1]", "Zwei[^2]", "[^1]: von A", "[^2]: von B"):
            self.assertIn(part, text)

    def test_links_follow_a_renamed_page(self):
        self.nb.create_page("Projekte:Alpha", "# Alpha\n")
        self.nb.create_page("Start", "Siehe [[Alpha|hier]] und `[[Alpha]]`.\n")
        self.nb.move_page("Projekte:Alpha", "Projekte:Beta")
        self.assertEqual(self.nb.read_page("Start")["content"], "Siehe [[Beta|hier]] und `[[Alpha]]`.\n")

    def test_conflict_is_reported_and_history_kept(self):
        self.nb.create_page("A", "eins")
        base = self.nb.read_page("A")["hash"]
        (self.nb.root / "A.md").write_text("fremd", "utf-8")
        self.assertTrue(self.nb.write_page("A", "meins", base)["conflict"])
        self.assertTrue(self.nb.write_page("A", "meins", base, force=True)["ok"])
        self.assertIn("fremd", self.nb.history_read("A", self.nb.history_list("A")[0]["ts"]))

    def test_tasks_tags_search_and_trash(self):
        self.nb.create_page("A", "- [ ] Müll raus [d: 2026-01-31] [r: monatlich] #haus\n")
        self.assertEqual(self.nb.tags(), [{"tag": "haus", "count": 1}])
        self.assertEqual(self.nb.search("mull")["total"], 1)
        r = self.nb.toggle_task("A", 0, None)
        self.assertTrue(r["recurred"])
        stamp = self.nb.delete_page("A")["stamp"]
        self.assertIsNone(self.nb.find("A"))
        self.nb.restore_trash(stamp)
        self.assertEqual(self.nb.find("a"), "A")

    def test_no_path_leaves_the_notebook(self):
        for bad in ("../x", "a/../../x"):
            with self.assertRaises(Fail):
                self.nb.abs(bad)
        with self.assertRaises(Fail):
            self.nb.page_path("..:x")
        self.assertEqual(P.sanitize_id("..:x"), "Unbenannt:x")

    def test_import_split_and_documents(self):
        doc = self.root / "handbuch.odt"
        doc.write_bytes(office.write_odt(md.parse("# Handbuch\n\nVorwort @team\n\n## Start\n\nText\n\n## Ende\n\nSchluss"), "H"))
        res = importers.run("split", [str(doc)], "current", self.nb.root)
        self.nb.scan()
        self.assertEqual(res["stats"]["pages"], 3)
        ids = sorted(self.nb.pages)
        self.assertEqual(ids, ["Dokument-Import:Handbuch", "Dokument-Import:Handbuch:01 Start", "Dokument-Import:Handbuch:02 Ende"])
        self.assertEqual(self.nb.tags(), [])

    def test_import_markdown_zip_skips_traversal(self):
        z = self.root / "a.zip"
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("Ordner/Seite.md", "[[Ordner/Andere]]")
            f.writestr("../boese.md", "x")
        importers.run("markdown", [str(z)], "new", self.root / "neu", name="Neu")
        self.assertFalse((self.root / "boese.md").exists())
        self.assertEqual((self.root / "neu" / "Ordner" / "Seite.md").read_text("utf-8"), "[[Ordner:Andere]]")


class Server(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.out = root / "export.docx"
        self.app = app.App(home=root / "home", dialog=lambda *a, **k: [str(self.out)])
        Notebook.create(root / "buch", "Buch")
        self.app.open_notebook(root / "buch")
        (root / "buch" / "Willkommen").mkdir()
        (root / "buch" / "Willkommen" / "x.html").write_text("<script>1</script>", "utf-8")
        self.server = app.make_server(self.app)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.cookie = f"ln{self.server.server_address[1]}={self.app.token}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def request(self, path, data=None, **headers):
        headers.setdefault("Host", f"{self.app.host}:{self.server.server_address[1]}")
        req = urllib.request.Request(self.base + path, data=data, headers=headers)
        try:
            with urllib.request.urlopen(req) as res:
                return res.status, dict(res.headers), res.read()
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read()

    def call(self, channel, arg=None):
        status, _, body = self.request("/api/" + channel, json.dumps(arg).encode(), Cookie=self.cookie, **{"X-Lacuna": "1"})
        self.assertEqual(status, 200)
        out = json.loads(body)
        self.assertTrue(out["ok"], out)
        return out["data"]

    def test_without_token_nothing_is_served(self):
        self.assertEqual(self.request("/")[0], 403)
        self.assertEqual(self.request("/api/state:get", b"null", **{"X-Lacuna": "1"})[0], 403)
        self.assertEqual(self.request("/api/state:get", b"null", Cookie=self.cookie)[0], 403)
        self.assertEqual(self.request("/api/state:get", b"null", Cookie=self.cookie, Origin="http://evil.example", **{"X-Lacuna": "1"})[0], 403)
        self.assertEqual(self.request("/", Host="evil.example", Cookie=self.cookie)[0], 403)

    def test_session_is_bound_to_its_own_name_and_the_ticket_works_once(self):
        port = self.server.server_address[1]
        self.assertEqual(self.request("/", Host=f"127.0.0.1:{port}", Cookie=self.cookie)[0], 403)

        class Stay(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a):
                return None

        def visit():
            req = urllib.request.Request(f"{self.base}/?t={ticket}", headers={"Host": f"{self.app.host}:{port}"})
            try:
                with urllib.request.build_opener(Stay).open(req) as res:
                    return res.status
            except urllib.error.HTTPError as e:
                return e.code

        ticket = self.app.ticket
        self.assertNotEqual(ticket, self.app.token)
        self.assertEqual((visit(), visit()), (303, 403))
        with self.assertRaises(OSError):
            app.make_server(self.app, port)

    def test_static_files_stay_inside_web(self):
        self.assertEqual(self.request("/..%2fapp.py", Cookie=self.cookie)[0], 404)
        self.assertEqual(self.request("/js/app.js", Cookie=self.cookie)[0], 200)

    def test_attachments_are_never_executed(self):
        status, headers, _ = self.request("/asset/Willkommen/x.html", Cookie=self.cookie)
        self.assertEqual((status, headers["Content-Disposition"]), (200, "attachment"))
        self.assertIn("sandbox", headers["Content-Security-Policy"])
        self.assertEqual(self.request("/asset/..%2f..%2fhome/settings.json", Cookie=self.cookie)[0], 404)

    def test_calls_export_print_and_board(self):
        self.assertEqual(self.call("state:get")["notebook"]["name"], "Buch")
        self.assertTrue(self.call("page:read", "Willkommen")["exists"])
        self.assertEqual(self.call("export:notebook", {"format": "docx"})["pages"], 1)
        self.assertTrue(self.out.stat().st_size > 1000)
        self.assertIn("Willkommen", self.request("/print", Cookie=self.cookie)[2].decode())
        r = self.call("board:write", {"name": "../B", "cards": [{"id": "1", "text": "a"}], "links": [], "baseHash": None})
        self.assertEqual(self.call("board:list"), ["-B"])
        self.call("board:write", {"name": "weg", "cards": [], "links": [], "baseHash": None})
        self.assertTrue(self.call("board:delete", "weg")["ok"])
        self.assertEqual(self.call("board:list"), ["-B"])
        self.assertEqual(self.call("board:read", "-B")["hash"], r["hash"])


class Hardening(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.nb = Notebook.create(self.root / "buch", "Buch", welcome=False)

    def tearDown(self):
        self.tmp.cleanup()

    def test_network_and_drive_paths_are_neutralised_without_touching_them(self):
        for rel in ("\\\\fremd\\share\\a.png", "//fremd/share/a.png"):
            self.assertEqual(self.nb.abs(rel).relative_to(self.nb.root).parts, ("fremd", "share", "a.png"))
        for rel in ("C:\\Windows\\win.ini", "a.hta::$DATA"):
            with self.assertRaises(Fail):
                self.nb.abs(rel)

    def test_hostile_text_is_parsed_quickly(self):
        cases = ["**a " * 2000, "*a" + "\\" * 3000, "# a" + " " * 20000 + "b", "`" * 3000 + "a", "[r:" + " " * 20000,
                 "|" + " " * 20000 + "x\n|" + " " * 20000 + "-x", "a" + " " * 20000 + "b", "<mark>" * 2000, "_a " * 3000,
                 "- [ ] a [r:" + " " * 20000 + "x", "[[" * 5000, "](" * 5000, ">" * 3000 + " x", "- " * 3000 + "x"]
        start = time.perf_counter()
        for text in cases:
            P.parse_page(text)
            md.write(md.parse(text))
        self.assertLess(time.perf_counter() - start, 20)

    def test_only_harmless_files_are_opened_directly(self):
        a, opened = app.App(home=self.root / "home"), []
        a.open_notebook(self.nb.root)
        for name in ("a.pdf", "b.html", "c.docm", "d.rdp", "e.svg", "f.library-ms"):
            (self.nb.root / name).write_bytes(b"x")
        real, app.open_path = app.open_path, lambda p: opened.append(Path(p).name)
        try:
            for name in ("a.pdf", "b.html", "c.docm", "d.rdp", "e.svg", "f.library-ms"):
                a.call("open:file", name)
        finally:
            app.open_path = real
        self.assertEqual(opened, ["a.pdf"] + ["buch"] * 5)

    def test_imported_text_stays_text_and_pictures_must_be_pictures(self):
        text = md.write([{"t": "p", "c": [{"text": '<div id="layer">'}]}])
        self.assertIn("\\<div", text)
        self.assertEqual(md.parse(text)[0]["c"], [{"text": '<div id="layer">'}])
        blocks = [{"t": "p", "c": [{"img": "doc-image-0.html", "alt": "x"}]}]
        sink = importers.Sink(self.nb.root)
        importers.place_images(blocks, {"doc-image-0.html": b"<script>1</script>"}, sink, "Seite")
        self.assertEqual((sink.stats["files"], "img" in blocks[0]["c"][0]), (0, False))

    def test_dtd_is_refused_in_any_encoding(self):
        for enc in ("utf-8", "utf-16"):
            data = io.BytesIO()
            with zipfile.ZipFile(data, "w") as z:
                z.writestr("content.xml", f'<?xml version="1.0" encoding="{enc}"?><!DOCTYPE a [<!ENTITY e "X">]><a>&e;</a>'.encode(enc))
            with self.assertRaises(ValueError):
                office.Archive(data.getvalue()).xml("content.xml")

    def test_broad_folders_are_never_notebooks(self):
        home = Path.home()
        for folder in (home, home / "Documents", home / "Desktop", home / "OneDrive - X", home / "OneDrive - X" / "Dokumente", Path(home.anchor), home.parent):
            self.assertTrue(app.too_broad(folder), folder)
        self.assertFalse(app.too_broad(home / "Documents" / "Lacuna Notes"))

    def test_board_tasks_write_back_into_the_note(self):
        self.nb.create_page("Seite", "# S\n\n- [ ] alt [d: 2027-01-05]\n")
        self.nb.set_task_text("Seite", 2, "alt [d: 2027-01-05]", "neu\nzweite [d: 1999-01-01]")
        self.assertIn("- [ ] neu zweite [d: 2027-01-05]", self.nb.read_page("Seite")["content"])
        with self.assertRaises(Fail):
            self.nb.set_task_text("Seite", 2, "alt [d: 2027-01-05]", "x")

    def test_inserted_date_counts_for_a_task(self):
        self.nb.create_page("Seite", "- [ ] a [t: 2027-01-05]\n")
        self.assertEqual(self.nb.tasks()[0]["due"], "2027-01-05")
        self.assertEqual([e["kind"] for e in self.nb.day_entries("2027-01-05")["entries"]], ["task"])
        self.nb.set_task_due("Seite", 0, "a [t: 2027-01-05]", "2027-01-07")
        self.assertEqual(self.nb.read_page("Seite")["content"], "- [ ] a [d: 2027-01-07]\n")

    def test_update_check_reads_only_versions(self):
        import urllib.error
        from unittest import mock
        from lacuna_notes import updates
        for answer, state in (({"tag_name": "v99.0.0"}, "newer"), ({"tag_name": "v1.0.0"}, "current"), ({"tag_name": "<b>"}, "none"),
                              (urllib.error.HTTPError(updates.API_URL, 404, "", {}, None), "none"), (OSError(), "error")):
            with mock.patch.object(updates, "_fetch", side_effect=[answer]):
                self.assertEqual(updates.check()["state"], state)

    def test_task_folder_takes_new_tasks(self):
        self.nb.add_task("Aufgaben:Umbau", "Waende\nstreichen")
        self.nb.add_task("Aufgaben:Umbau", "Boden")
        self.assertIn("- [ ] Waende streichen\n- [ ] Boden\n", self.nb.read_page("Aufgaben:Umbau")["content"])

    def test_task_size_is_kept_in_the_note(self):
        self.nb.create_page("Seite", "- [ ] a [d: 2027-01-05]\n")
        self.nb.set_task_size("Seite", 0, "a [d: 2027-01-05]", "groß")
        self.assertIn("- [ ] a [d: 2027-01-05] [g: groß]", self.nb.read_page("Seite")["content"])
        self.nb.set_task_text("Seite", 0, "a [d: 2027-01-05] [g: groß]", "b")
        self.assertIn("- [ ] b [g: groß] [d: 2027-01-05]", self.nb.read_page("Seite")["content"])
        with self.assertRaises(Fail):
            self.nb.set_task_size("Seite", 0, "b [g: groß] [d: 2027-01-05]", "riesig")

    def test_task_from_a_folder_moves_to_another(self):
        self.nb.create_page("Aufgaben:Alt", "- [x] a [d: 2027-01-05]\n  - Notiz\n- [ ] b\n")
        self.nb.move_task("Aufgaben:Alt", 0, "a [d: 2027-01-05]", "Aufgaben:Umbau")
        self.assertEqual(self.nb.read_page("Aufgaben:Alt")["content"], "- [ ] b\n")
        self.assertIn("- [x] a [d: 2027-01-05]\n  - Notiz\n", self.nb.read_page("Aufgaben:Umbau")["content"])

    def test_only_web_and_mail_addresses_are_opened(self):
        from unittest import mock
        from lacuna_notes import app as A
        with mock.patch.object(A.webbrowser, "open") as opened:
            A.App.c_open_external(None, "https://example.org/a?b=1")
            for bad in ("mailto:a@b.de", "file:///C:/x", "C:\\x.exe", "javascript:alert(1)", "https://a b", ""):
                with self.assertRaises(Fail):
                    A.App.c_open_external(None, bad)
        opened.assert_called_once_with("https://example.org/a?b=1")

    def test_trash_and_browser_on_mac_and_linux(self):
        from unittest import mock

        from lacuna_notes import app as A
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            (home / ".Trash" / "nb").mkdir(parents=True)
            (home / "nb").mkdir()
            with mock.patch.object(A.sys, "platform", "darwin"), mock.patch.object(A.Path, "home", return_value=home):
                A.recycle(home / "nb")
            self.assertFalse((home / "nb").exists())
            self.assertEqual(len(list((home / ".Trash").iterdir())), 2)
        with mock.patch.object(A.sys, "platform", "linux"), mock.patch.object(A.os, "name", "posix"), \
                mock.patch.object(A.shutil, "which", return_value="/usr/bin/gio"), mock.patch.object(A.subprocess, "run") as run:
            run.return_value.returncode = 0
            A.recycle("/x/nb")
            self.assertEqual(run.call_args[0][0], ["/usr/bin/gio", "trash", "--", "/x/nb"])
            run.return_value.returncode = 1
            self.assertRaises(A.Fail, A.recycle, "/x/nb")

    def test_hostile_board_files_are_cleaned(self):
        from lacuna_notes.app import clean_board
        cards, links = clean_board({"cards": [{"id": "a", "x": 1, "y": 2, "size": "constructor", "color": "\"><img>", "alone": 1},
                                              {"id": "b", "x": "1", "y": 2}, 7],
                                    "links": [{"from": "a", "to": "b"}, {"from": "a", "to": "a", "cut": True}, None]})
        self.assertEqual(cards, [{"id": "a", "x": 1, "y": 2, "text": ""}])
        self.assertEqual(links, [{"from": "a", "to": "a", "cut": True}])
        self.assertEqual(clean_board([1, 2]), ([], []))

    def test_broken_settings_file_and_linked_folders(self):
        (self.nb.root / "lacuna-notes.json").write_text("[1]", "utf-8")
        outside = self.root / "fremd"
        outside.mkdir()
        (outside / "Geheim.md").write_text("geheim", "utf-8")
        if os.name == "nt":
            import _winapi
            _winapi.CreateJunction(str(outside), str(self.nb.root / "Link"))
            _winapi.CreateJunction(str(self.nb.root), str(self.nb.root / ".lacuna-notes-trash"))
        nb = Notebook.open(self.nb.root)
        self.assertNotIn("Link:Geheim", nb.pages)
        if os.name == "nt":
            with self.assertRaises(Fail):
                nb.empty_trash()
            os.rmdir(self.nb.root / "Link")
            os.rmdir(self.nb.root / ".lacuna-notes-trash")


if __name__ == "__main__":
    unittest.main()
