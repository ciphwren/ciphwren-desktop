#!/usr/bin/env python3
"""Ciphwren Desktop on macOS and Windows: the launcher and the server in one program.

bundle.sh builds this, with serve.py and the web build, into one program (PyInstaller): "Ciphwren
Desktop.app" on macOS, ciphwren-desktop.exe on Windows. get.sh (macOS) and get.ps1 (Windows) install it.
Linux has the bash launcher (ciphwren-desktop) and install.sh instead; this does the same:

    ciphwren-desktop               open the window, after starting the server when it isn't running
    ciphwren-desktop --serve       run the server (what the start at login runs, and what the above starts)
    ciphwren-desktop --stop        stop the server it started
    ciphwren-desktop --status      whether its server runs: "ours", "other" (another program has the port) or "none"
    ciphwren-desktop --configure [--port N] [--browser B] [--profile own|shared] [--low-memory 1|0]
                                   change the settings (what isn't given stays)
    ciphwren-desktop --version
    ciphwren-desktop --print-port  the port it's on (for the installers)

The settings, the window's browser profile, the reminders and the server's log are in the data folder:
~/Library/Application Support/Ciphwren Desktop on macOS, %LOCALAPPDATA%\\Ciphwren Desktop on Windows
(CIPHWREN_DESKTOP_DATA sets another one)."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

import serve

APP = "Ciphwren Desktop"
FROZEN = getattr(sys, "frozen", False)
# Where the web build, the profile settings, the icon and VERSION are: in the program, or next to this
HERE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
WINDOWS = sys.platform == "win32"
SETTINGS = {"port": 8092, "browser": "", "profile": "own", "lowMemory": True}
# The flags of LOW_MEMORY, the same as in the Linux launcher (see open_window there)
LOW_MEMORY_FLAGS = ["--renderer-process-limit=2", "--disable-background-networking", "--disable-component-update", "--disable-sync",
                    "--disable-default-apps",
                    "--disable-features=SpareRendererForSitePerProcess,Translate,OptimizationHints,MediaRouter,BackForwardCache"]


def data_dir():
    if os.environ.get("CIPHWREN_DESKTOP_DATA"):
        return os.environ["CIPHWREN_DESKTOP_DATA"]
    if WINDOWS:
        return os.path.join(os.environ["LOCALAPPDATA"], APP)
    return os.path.expanduser(f"~/Library/Application Support/{APP}")


DATA = data_dir()
SETTINGS_FILE = os.path.join(DATA, "settings.json")
PID_FILE = os.path.join(DATA, "serve.pid")
LOG_FILE = os.path.join(DATA, "serve.log")


def read_settings():
    settings = dict(SETTINGS)
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        saved = {}
    if isinstance(saved, dict):
        settings.update({k: v for k, v in saved.items() if k in SETTINGS and isinstance(v, type(SETTINGS[k]))})
    return settings


def tell(message):
    """Says something to the user: on the terminal it was run from, or else (from the Start menu, the
    Applications folder, the Dock) in a dialog."""
    if sys.stderr is not None and sys.stderr.isatty():
        print(message, file=sys.stderr)
        return
    print(message, flush=True)
    if WINDOWS:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, message, APP, 0x10)
    else:
        subprocess.run(["osascript", "-e", "on run argv", "-e", f'display alert "{APP}" message (item 1 of argv)', "-e", "end run", message],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)


# (never through the system's proxy, which Windows and macOS would otherwise use for 127.0.0.1 too)
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def server(port):
    """Whether this app's server answers on the port: "ours", "other" or "none"."""
    try:
        response = LOCAL.open(f"http://127.0.0.1:{port}/", timeout=2)
    except urllib.error.HTTPError as e:
        response = e
    except OSError:
        return "none"
    return "ours" if (response.headers.get("Server") or "").startswith("CiphwrenDesktop") else "other"


def start(settings):
    port = settings["port"]
    state = server(port)
    if state == "ours":
        return True
    if state == "other":
        tell(f"Another program uses port {port}. Install {APP} on another one, e.g. with PORT={port + 1}.")
        return False
    os.makedirs(DATA, exist_ok=True)
    command = [sys.executable, "--serve"] if FROZEN else [sys.executable, os.path.abspath(__file__), "--serve"]
    with open(LOG_FILE, "ab") as log:
        # (in a session of its own, so that it keeps running when the window's browser and this are gone)
        if WINDOWS:
            options = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW}
        else:
            options = {"start_new_session": True}
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log, close_fds=True, **options)
    with open(PID_FILE, "w") as f:
        f.write(str(process.pid))
    for _ in range(40):
        if server(port) == "ours":
            return True
        if process.poll() is not None:
            break
        time.sleep(0.25)
    tell(f"{APP}'s server didn't start, see {LOG_FILE}")
    return False


def stop(settings):
    # (the pid file can be of a server that ended long ago, its number now another program's)
    if server(settings["port"]) == "ours":
        try:
            with open(PID_FILE) as f:
                os.kill(int(f.read().strip()), 15)
            print(f"Stopped {APP}'s server")
        except (OSError, ValueError):
            print(f"{APP}'s server was started at login; the installer's uninstall stops it")
    try:
        os.remove(PID_FILE)
    except OSError:
        pass


def run_server(settings):
    os.makedirs(DATA, exist_ok=True)
    options = ["--open-links"] if settings["profile"] == "own" else []
    serve.main(["--port", str(settings["port"]), "--dir", os.path.join(HERE, "site"),
                "--reminders", os.path.join(DATA, "reminders.json")] + options)


# The browsers that can open the app in a window of its own (Chromium-based ones without tabs and
# address bar), in the order they're looked for: the same as on Linux
def browsers():
    if WINDOWS:
        local = os.environ.get("LOCALAPPDATA", "")
        programs = [os.environ.get(x, "") for x in ("ProgramFiles", "ProgramFiles(x86)")] + [local]
        found = [
            ("chromium", [os.path.join(local, r"Chromium\Application\chrome.exe")]),
            ("chrome", [os.path.join(p, r"Google\Chrome\Application\chrome.exe") for p in programs]),
            ("brave", [os.path.join(p, r"BraveSoftware\Brave-Browser\Application\brave.exe") for p in programs]),
            ("edge", [os.path.join(p, r"Microsoft\Edge\Application\msedge.exe") for p in programs]),
            ("firefox", [os.path.join(p, r"Mozilla Firefox\firefox.exe") for p in programs]),
        ]
    else:
        apps = ["/Applications", os.path.expanduser("~/Applications")]
        found = [
            ("chromium", [f"{a}/Chromium.app/Contents/MacOS/Chromium" for a in apps]),
            ("chrome", [f"{a}/Google Chrome.app/Contents/MacOS/Google Chrome" for a in apps]),
            ("brave", [f"{a}/Brave Browser.app/Contents/MacOS/Brave Browser" for a in apps]),
            ("edge", [f"{a}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" for a in apps]),
            ("firefox", [f"{a}/Firefox.app/Contents/MacOS/firefox" for a in apps]),
        ]
    return [(name, path) for name, paths in found for path in paths if os.path.isfile(path)]


def find_browser(wanted):
    """The browser to open the window in: (kind, path), kind "chromium" or "firefox"; or None for the
    default browser. BROWSER is one of the names above (chrome, edge…), or a path to a browser's program."""
    if wanted and os.path.isfile(wanted):
        return ("firefox" if "firefox" in os.path.basename(wanted).lower() else "chromium", wanted)
    for name, path in browsers():
        if not wanted or wanted.lower() == name:
            return ("firefox" if name == "firefox" else "chromium", path)
    return None


def open_window(settings):
    url = f"http://localhost:{settings['port']}"
    browser = find_browser(settings["browser"])
    own = settings["profile"] == "own"
    if browser is None:
        # (Safari, or whatever the default browser is: a usual tab)
        if WINDOWS:
            os.startfile(url)
        else:
            subprocess.run(["open", url], check=False)
        return
    kind, path = browser
    if kind == "chromium":
        command = [path]
        if own:
            profile = os.path.join(DATA, "profile")
            preferences = os.path.join(profile, "Default", "Preferences")
            if not os.path.exists(preferences):
                os.makedirs(os.path.dirname(preferences), exist_ok=True)
                os.chmod(profile, 0o700)
                shutil.copyfile(os.path.join(HERE, "chromium-preferences.json"), preferences)
            command += [f"--user-data-dir={profile}", "--disable-extensions", "--no-first-run", "--no-default-browser-check"]
        if settings["lowMemory"]:
            command += LOW_MEMORY_FLAGS
        command.append(f"--app={url}")
    else:
        command = [path]
        if own:
            profile = os.path.join(DATA, "profile-firefox")
            os.makedirs(profile, exist_ok=True)
            os.chmod(profile, 0o700)
            shutil.copyfile(os.path.join(HERE, "firefox-user.js"), os.path.join(profile, "user.js"))
            command += ["-profile", profile]
        command += ["-new-window", url]
    options = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if WINDOWS else {"start_new_session": True}
    subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, **options)


def configure(args):
    settings = read_settings()
    if args.port is not None:
        settings["port"] = args.port
    if args.browser is not None:
        settings["browser"] = args.browser
    if args.profile is not None:
        settings["profile"] = args.profile
    if args.low_memory is not None:
        settings["lowMemory"] = args.low_memory == "1"
    os.makedirs(DATA, exist_ok=True)
    with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2)


def main():
    # (a program built without a console, on Windows, has nowhere to print to: it goes to the log)
    if sys.stdout is None or sys.stderr is None:
        os.makedirs(DATA, exist_ok=True)
        sys.stdout = sys.stderr = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
    parser = argparse.ArgumentParser(prog="ciphwren-desktop", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    actions = parser.add_mutually_exclusive_group()
    for action in ("--serve", "--start", "--stop", "--status", "--configure", "--version", "--print-port"):
        actions.add_argument(action, action="store_true")
    parser.add_argument("--port", type=int)
    parser.add_argument("--browser")
    parser.add_argument("--profile", choices=("own", "shared"))
    parser.add_argument("--low-memory", choices=("1", "0"))
    args = parser.parse_args()
    if args.version:
        with open(os.path.join(HERE, "VERSION"), encoding="utf-8") as f:
            print(f.read().strip())
        return
    if args.configure:
        configure(args)
        return
    settings = read_settings()
    if args.print_port:
        print(settings["port"])
    elif args.serve:
        run_server(settings)
    elif args.stop:
        stop(settings)
    elif args.status:
        print(server(settings["port"]))
    elif args.start:
        sys.exit(0 if start(settings) else 1)
    elif start(settings):
        open_window(settings)
    else:
        sys.exit(1)


if __name__ == "__main__":
    main()
