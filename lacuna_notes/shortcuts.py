"""Verknüpfungen, damit Lacuna Notes wie ein normales Programm startet.

Windows: .lnk-Dateien im Startmenü und auf dem Desktop. macOS: ein kleines App-Paket in „Programme“ des Benutzers und auf dem
Schreibtisch. Linux: .desktop-Dateien im Anwendungsmenü und auf dem Schreibtisch.
"""
import os
import plistlib
import shutil
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = Path(__file__).resolve().parent / "web"
NAME = "Lacuna Notes"
ABOUT = "Wiki-Notizbuch / wiki notebook"

PS = ("$ErrorActionPreference='Stop';$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LN_LNK);"
      "$s.TargetPath=$env:LN_TARGET;$s.Arguments=$env:LN_ARGS;$s.WorkingDirectory=$env:LN_WD;"
      "$s.IconLocation=$env:LN_ICON+',0';$s.Description=$env:LN_DESC;$s.Save()")


def _windows_desktop():
    """Der wirkliche Desktop: Bei OneDrive liegt er nicht unter dem Benutzerordner."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
            path = Path(os.path.expandvars(winreg.QueryValueEx(k, "Desktop")[0]))
        if path.is_dir():
            return path
    except (ImportError, OSError):
        pass
    return Path.home() / "Desktop"


def _linux_desktop():
    """Schreibtischordner laut user-dirs.dirs (deutsch meist „Schreibtisch“), sonst ~/Desktop."""
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "user-dirs.dirs"
    try:
        for line in config.read_text(encoding="utf-8").splitlines():
            name, _, value = line.strip().partition("=")
            path = Path(value.strip().strip('"').replace("$HOME", str(Path.home())))
            if name == "XDG_DESKTOP_DIR" and value and path.is_absolute() and path != Path.home():
                return path
    except OSError:
        pass
    return Path.home() / "Desktop"


def targets():
    """Die Pfade der Verknüpfungen: erst Startmenü bzw. Anwendungsmenü, dann Schreibtisch."""
    forced = os.environ.get("LACUNA_NOTES_SHORTCUT_DIR")  # nur für Tests
    if sys.platform == "win32":
        name, dirs = NAME + ".lnk", [Path(os.environ.get("APPDATA", "")) / "Microsoft/Windows/Start Menu/Programs", _windows_desktop]
    elif sys.platform == "darwin":
        name, dirs = NAME + ".app", [Path.home() / "Applications", Path.home() / "Desktop"]
    else:
        data = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share")
        name, dirs = "lacuna-notes.desktop", [data / "applications", _linux_desktop]
    if forced:
        return [Path(forced) / "menu" / name, Path(forced) / "desktop" / name]
    return [(d() if callable(d) else d) / name for d in dirs]


def _windows(path):
    pyw = Path(sys.executable).with_name("pythonw.exe")  # ohne Konsolenfenster
    env = dict(os.environ, LN_LNK=str(path), LN_TARGET=str(pyw if pyw.is_file() else sys.executable),
               LN_ARGS=f'"{ROOT / "Lacuna-Notes.pyw"}"', LN_WD=str(ROOT), LN_ICON=str(WEB / "lacuna-notes.ico"), LN_DESC=ABOUT)
    r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", PS], env=env, capture_output=True,
                       timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode != 0 or not path.is_file():
        raise OSError(r.stderr.decode(errors="replace").strip()[:300])


def _linux(path):
    def quote(s):
        for a in ('\\', '"', "`", "$"):
            s = s.replace(a, "\\" + a)
        return '"' + s + '"'
    path.write_text("\n".join(["[Desktop Entry]", "Type=Application", "Name=" + NAME, "Comment=" + ABOUT,
                               f"Exec={quote(sys.executable)} -m lacuna_notes", f"Path={ROOT}", f"Icon={WEB / 'icon.png'}",
                               "Terminal=false", "Categories=Office;Utility;"]) + "\n", encoding="utf-8")
    path.chmod(0o755)
    if path.parent == _linux_desktop() and shutil.which("gio"):
        subprocess.run(["gio", "set", str(path), "metadata::trusted", "true"], capture_output=True, timeout=10)


def _mac(path):
    macos, resources = path / "Contents/MacOS", path / "Contents/Resources"
    macos.mkdir(parents=True, exist_ok=True)
    resources.mkdir(parents=True, exist_ok=True)

    def quote(s):
        return "'" + str(s).replace("'", "'\\''") + "'"
    script = macos / "LacunaNotes"
    script.write_text(f"#!/bin/sh\ncd {quote(ROOT)} || exit 1\nexec {quote(sys.executable)} -m lacuna_notes\n", encoding="utf-8")
    script.chmod(0o755)
    png = (WEB / "icon.png").read_bytes()
    body = b"ic08" + struct.pack(">I", len(png) + 8) + png  # 256 x 256
    (resources / "LacunaNotes.icns").write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)
    with open(path / "Contents/Info.plist", "wb") as f:
        plistlib.dump({"CFBundleName": NAME, "CFBundleIdentifier": "org.lacuna-notes.app", "CFBundleExecutable": "LacunaNotes",
                       "CFBundleIconFile": "LacunaNotes", "CFBundlePackageType": "APPL", "CFBundleVersion": "1"}, f)


def create():
    """Verknüpfungen anlegen oder erneuern. Gibt die Pfade zurück."""
    make = _windows if sys.platform == "win32" else _mac if sys.platform == "darwin" else _linux
    made = targets()
    for path in made:
        path.parent.mkdir(parents=True, exist_ok=True)
        make(path)
    return made
