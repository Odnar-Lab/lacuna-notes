import json
import os
import re
import sys
import tempfile
import threading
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
        self.assertEqual(self.call("board:read", "-B")["hash"], r["hash"])


if __name__ == "__main__":
    unittest.main()
