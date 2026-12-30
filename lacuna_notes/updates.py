"""Nachsehen, ob es eine neuere Version gibt – nur auf Klick, nur bei api.github.com.

Es wird nichts heruntergeladen oder installiert. Das Repository steht fest im Code."""
import json
import re
import urllib.error
import urllib.parse
import urllib.request

from . import __version__

REPO = "Odnar-Lab/lacuna-notes"
API_URL = "https://api.github.com/repos/%s/releases/latest" % REPO
PAGE = "https://github.com/%s/releases" % REPO
MAX_BYTES = 262144


def parse(version):
    m = re.fullmatch(r"[vV]?(\d{1,4})\.(\d{1,4})\.(\d{1,4})", str(version or "").strip())
    return tuple(int(x) for x in m.groups()) if m else ()


class _GitHubOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        p = urllib.parse.urlparse(newurl)
        if p.scheme != "https" or p.hostname not in ("api.github.com", "github.com"):
            raise urllib.error.URLError("Weiterleitung abgelehnt")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _fetch():
    req = urllib.request.Request(API_URL, headers={"User-Agent": "LacunaNotes/" + __version__, "Accept": "application/vnd.github+json"})
    with urllib.request.build_opener(_GitHubOnly).open(req, timeout=5) as r:
        raw = r.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Antwort zu groß")
    return json.loads(raw.decode("utf-8", "replace"))


def check():
    """state: newer | current | none (noch nichts veröffentlicht) | error"""
    try:
        data = _fetch()
        latest = parse(data.get("tag_name")) if not (data.get("draft") or data.get("prerelease")) else ()
    except urllib.error.HTTPError as e:
        return {"state": "none" if e.code == 404 else "error", "latest": ""}
    except Exception:  # kein Netz oder unleserliche Antwort
        return {"state": "error", "latest": ""}
    if not latest:
        return {"state": "none", "latest": ""}
    return {"state": "newer" if latest > parse(__version__) else "current", "latest": ".".join(map(str, latest))}
