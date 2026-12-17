#!/usr/bin/env python3
"""PROTOTYPE, throwaway: compares the RAM of Ciphwren Desktop in its Chromium app window (as the
launcher opens it) and in the Tauri prototype (WebKitGTK), running the same scenario (bench.js).

  ./bench.py prepare                    # site/: the installed web build, with bench.js added
  ./bench.py run chromium tauri --runs 3

Each run starts with a new, empty profile and logs in to an account on the local test server
(seeded with e2e/seed.js), closes the window, and opens it again with that profile (logged in, as
it's used every day). At each phase of the scenario it waits SETTLE seconds, then sums the
memory of every process of the window (PSS: shared pages split between the processes that share them,
so the sum is what the app adds to the computer's RAM). The Chromium window also needs serve.py,
measured on its own."""
import argparse
import json
import os
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import urllib.parse
import http.server

HERE = os.path.dirname(os.path.abspath(__file__))
PROTOTYPE = os.path.dirname(HERE)
SITE = os.path.join(PROTOTYPE, "site")
INSTALLED = os.path.expanduser("~/.local/share/ciphwren-desktop")
SERVE = os.path.join(INSTALLED, "serve.py")
TAURI_BINARY = os.path.join(PROTOTYPE, "target", "release", "ciphwren-desktop-tauri-prototype")
PORT = 8095
CONFIG = {"user": "ram-bench", "password": "ram-bench-password", "server": "http://127.0.0.1:3735"}
# The launcher's flags (desktop/ciphwren-desktop: PROFILE=own, LOW_MEMORY=1)
CHROMIUM_FLAGS = ["--disable-extensions", "--no-first-run", "--no-default-browser-check",
                  "--renderer-process-limit=2", "--disable-background-networking", "--disable-component-update",
                  "--disable-sync", "--disable-default-apps",
                  "--disable-features=SpareRendererForSitePerProcess,Translate,OptimizationHints,MediaRouter,BackForwardCache",
                  "--window-size=1400,900"]


def prepare(source):
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(source, SITE)
    shutil.copy(os.path.join(HERE, "bench.js"), os.path.join(SITE, "bench.js"))
    index = os.path.join(SITE, "index.html")
    with open(index) as f:
        page = f.read()
    with open(index, "w") as f:
        f.write(page.replace("</body>", '<script src="/bench.js" defer></script></body>'))
    print(f"Prepared {SITE} from {source}")


def processes():
    """{pid: (ppid, cmdline)} of every process"""
    ret = {}
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open(f"/proc/{pid}/stat") as f:
                ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                cmdline = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
        except OSError:
            continue
        ret[int(pid)] = (ppid, cmdline)
    return ret


def tree(root, marker):
    """The process and its descendants, and processes whose command line has the marker (e.g. the
    profile's folder, for processes that left the tree)"""
    procs = processes()
    found = {root} | {pid for pid, (_, cmd) in procs.items() if marker and marker in cmd}
    while True:
        more = {pid for pid, (ppid, _) in procs.items() if ppid in found} - found
        if not more:
            break
        found |= more
    return {pid: procs[pid][1] for pid in found if pid in procs}


def memory(pid):
    """(PSS, USS, RSS) in KiB"""
    values = {}
    with open(f"/proc/{pid}/smaps_rollup") as f:
        for line in f:
            parts = line.split()
            if len(parts) >= 2 and parts[1].isdigit():
                values[parts[0].rstrip(":")] = int(parts[1])
    return values.get("Pss", 0), values.get("Private_Clean", 0) + values.get("Private_Dirty", 0), values.get("Rss", 0)


def kind(cmd):
    for word in cmd.split():
        if word.startswith("--type="):
            sub = next((w.split("=", 1)[1] for w in cmd.split() if w.startswith("--utility-sub-type=")), "")
            return word[7:] + (f" ({sub.split('.')[0]})" if sub else "")
    base = os.path.basename(cmd.split()[0]) if cmd else "?"
    return base


def measure(root, marker):
    rows = []
    for pid, cmd in tree(root, marker).items():
        try:
            pss, uss, rss = memory(pid)
        except OSError:
            continue
        rows.append({"pid": pid, "kind": kind(cmd), "pss": pss, "uss": uss, "rss": rss})
    rows.sort(key=lambda r: -r["pss"])
    return {"pss": sum(r["pss"] for r in rows), "uss": sum(r["uss"] for r in rows),
            "rss": sum(r["rss"] for r in rows), "processes": rows}


class Run:
    def __init__(self, variant, settle, detail=False):
        self.variant, self.settle, self.detail = variant, settle, detail
        self.phases, self.error, self.done = {}, None, threading.Event()
        self.root = self.marker = self.serve = self.session = None

    def handler(run):
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, body):
                data = json.dumps(body).encode()
                self.send_response(200)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                url = urllib.parse.urlsplit(self.path)
                query = urllib.parse.parse_qs(url.query)
                if url.path == "/config":
                    self.reply({**CONFIG, "session": run.session, "detail": run.detail})
                elif url.path == "/mark":
                    phase = query["phase"][0]
                    time.sleep(run.settle)
                    result = measure(run.root, run.marker)
                    result["page_seconds"] = float(query["seconds"][0])
                    result["elements"] = int(query.get("elements", ["0"])[0])
                    result["rows"] = int(query.get("rows", ["0"])[0])
                    if run.serve:
                        result["serve.py"] = memory(run.serve.pid)[0]
                    run.phases[phase] = result
                    print(f"  {run.variant} {phase}: PSS {result['pss'] / 1024:.0f} MiB "
                          f"({len(result['processes'])} processes, at {result['page_seconds']:.0f} s; "
                          f"{result['elements']} elements, {result['rows']} note rows)", flush=True)
                    self.reply({"ok": True})
                elif url.path == "/done":
                    run.done.set()
                    self.reply({"ok": True})
                elif url.path == "/error":
                    run.error = query.get("message", ["?"])[0]
                    run.done.set()
                    self.reply({"ok": True})
                else:
                    self.send_error(404)
        return Handler

    def start(self, tmp):
        env = dict(os.environ)
        if self.variant == "chromium":
            self.serve = subprocess.Popen(["python3", SERVE, "--port", str(PORT), "--dir", SITE, "--open-links"],
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(1)
            profile = os.path.join(tmp, "profile")
            os.makedirs(os.path.join(profile, "Default"), exist_ok=True)
            self.marker = profile
            return subprocess.Popen(["chromium-browser", f"--user-data-dir={profile}", *CHROMIUM_FLAGS,
                                     f"--app=http://localhost:{PORT}"],
                                    env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        # (its own data and cache folders, so it starts with no data, like the new Chromium profile)
        env["XDG_DATA_HOME"] = os.path.join(tmp, "data")
        env["XDG_CACHE_HOME"] = os.path.join(tmp, "cache")
        env["XDG_CONFIG_HOME"] = os.path.join(tmp, "config")
        self.marker = None
        return subprocess.Popen([TAURI_BINARY], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                start_new_session=True)

    def go(self, timeout):
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 8099), self.handler())
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory(prefix=f"cw-bench-{self.variant}-") as tmp:
            for self.session in ("fresh", "reopen"):
                self.done.clear()
                window = self.start(tmp)
                self.root = window.pid
                finished = self.done.wait(timeout)
                # (closed as the window's close button would, so that the browser saves its storage)
                os.killpg(window.pid, signal.SIGTERM)
                try:
                    window.wait(15)
                except subprocess.TimeoutExpired:
                    os.killpg(window.pid, signal.SIGKILL)
                if self.serve:
                    self.serve.terminate()
                    self.serve.wait()
                    self.serve = None
                time.sleep(3)
                if not finished:
                    self.error = self.error or f"{self.session}: timed out after {timeout} s"
                if self.error:
                    break
        server.shutdown()
        server.server_close()
        return {"variant": self.variant, "phases": self.phases, "error": self.error}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("prepare").add_argument("source", nargs="?", default=os.path.join(INSTALLED, "site"),
                                           help="the web build (default: the installed one)")
    run = sub.add_parser("run")
    run.add_argument("variants", nargs="+", choices=["chromium", "tauri"])
    run.add_argument("--runs", type=int, default=3)
    run.add_argument("--settle", type=float, default=20)
    run.add_argument("--timeout", type=float, default=600)
    run.add_argument("--user", default=CONFIG["user"], help="the test account (ram-bench: seed.js; ram-bench-large: seed-large.js)")
    run.add_argument("--detail", action="store_true", help="also measure after each section (Alt+1 to Alt+5)")
    args = parser.parse_args()
    if args.command == "prepare":
        prepare(args.source)
        return
    CONFIG["user"] = args.user
    out = os.path.join(HERE, "results")
    os.makedirs(out, exist_ok=True)
    results = []
    for i in range(args.runs):
        # (alternating, so that whatever else the computer does affects both alike)
        for variant in args.variants:
            print(f"run {i + 1}/{args.runs}: {variant}", flush=True)
            result = Run(variant, args.settle, args.detail).go(args.timeout)
            if result["error"]:
                print(f"  ERROR: {result['error']}", flush=True)
            results.append(result)
    path = os.path.join(out, time.strftime("%Y%m%d-%H%M%S") + f"-{args.user}.json")
    with open(path, "w") as f:
        json.dump(results, f, indent=1)
    print(f"Saved {path}")


if __name__ == "__main__":
    main()
