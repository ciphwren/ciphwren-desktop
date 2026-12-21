// The notifications of the reminders, shown by the app's local server (desktop/serve.py): it takes
// them only from the app, shows each one when it's due with notify-send (here a stand-in that writes
// down what it was given), once, also after the server was started again, and keeps them only
// readable by the user. With --open-links, it opens the app's links (only web, email and phone links)
// with xdg-open (a stand-in too). /latest-version finds the latest release (from a stand-in for GitHub).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const serve = path.join(__dirname, "..", "desktop", "serve.py");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serve-test-"));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "site"));
  fs.writeFileSync(path.join(dir, "site", "index.html"), "<!doctype html>");
  // (one line per notification, with its arguments as JSON)
  fs.writeFileSync(path.join(dir, "bin", "notify-send"), `#!/usr/bin/env python3\nimport json, sys\nopen(${JSON.stringify(path.join(dir, "shown"))}, "a").write(json.dumps(sys.argv[1:]) + "\\n")\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "bin", "xdg-open"), `#!/usr/bin/env python3\nimport json, sys\nopen(${JSON.stringify(path.join(dir, "opened"))}, "a").write(json.dumps(sys.argv[1:]) + "\\n")\n`, { mode: 0o755 });
  return dir;
}

async function start(dir, port, options = []) {
  const server = spawn("python3", [serve, "--port", String(port), "--dir", path.join(dir, "site"), "--reminders", path.join(dir, "reminders.json"), "--check-every", "0.2", ...options],
    { env: { ...process.env, PATH: `${path.join(dir, "bin")}:${process.env.PATH}` }, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`http://localhost:${port}/`);
      return server;
    } catch (e) {
      await sleep(100);
    }
  }
  throw new Error("serve.py didn't start");
}

const lines = (file) => (fs.existsSync(file)) ? fs.readFileSync(file, "utf8").trim().split("\n").map((x) => JSON.parse(x)) : [];
const shown = (dir) => lines(path.join(dir, "shown"));
const opened = (dir) => lines(path.join(dir, "opened"));

// (with http, as fetch doesn't send another Host)
function request(port, method, where, body, headers) {
  const data = (body === undefined) ? "" : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: where, method,
      headers: { Host: `localhost:${port}`, ...((body === undefined) ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) }), ...headers } },
    (res) => {
      const chunks = [];
      res.on("data", (x) => chunks.push(x));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end(data);
  });
}
const post = (port, body, headers = {}) => request(port, "POST", "/reminders", body, { "X-Ciphwren-Request": "reminders", ...headers });
const openLink = (port, body, headers = {}) => request(port, "POST", "/open-link", body, { "X-Ciphwren-Request": "open", ...headers });

test("the server shows the reminders the app hands it when they're due, once", async (t) => {
  const dir = setup();
  const port = 18000 + Math.floor(Math.random() * 1000);
  let server = await start(dir, port);
  t.after(() => {
    server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const soon = Date.now() + 600;
  const reminders = [
    { key: "cal/a/1", at: soon, title: "Dentist", body: "Friday 23 October, 09:00–10:00 · <b>Room</b> & 3" },
    { key: "cal/b/1", at: Date.now() + 3600 * 1000, title: "Later", body: "" },
    // (more than an hour late: missed, not shown anymore)
    { key: "cal/c/1", at: Date.now() - 2 * 3600 * 1000, title: "Long ago", body: "" },
  ];
  // Only from the app: with its header, for its own host name, and as JSON
  assert.equal((await post(port, { reminders }, { "X-Ciphwren-Request": "" })).status, 403);
  assert.equal((await post(port, { reminders }, { Host: "attacker.example.com" })).status, 403);
  assert.equal((await post(port, { reminders }, { "Content-Type": "text/plain" })).status, 403);
  await sleep(1200);
  assert.deepEqual(shown(dir), []);

  assert.equal((await post(port, { reminders })).status, 204);
  await sleep(1200);
  const icon = path.join(path.dirname(serve), "icon.png");
  assert.deepEqual(shown(dir), [["--app-name=Ciphwren Desktop", ...(fs.existsSync(icon) ? [`--icon=${icon}`] : []), "--", "Dentist",
    "Friday 23 October, 09:00–10:00 · &lt;b&gt;Room&lt;/b&gt; &amp; 3"]]);
  assert.equal(fs.statSync(path.join(dir, "reminders.json")).mode & 0o777, 0o600);

  // The app sends them again (e.g. after a sync), and the server is started again: not shown twice
  await post(port, { reminders });
  server.kill();
  await sleep(300);
  server = await start(dir, port);
  await sleep(800);
  assert.equal(shown(dir).length, 1);

  // Logging out empties them
  await post(port, { reminders: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "reminders.json"), "utf8")).reminders, []);
});

test("with --open-links, the server opens the app's web, email and phone links in the default browser", async (t) => {
  const dir = setup();
  const port = 18000 + Math.floor(Math.random() * 1000);
  let server = await start(dir, port);
  t.after(() => {
    server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // Without it, there's no such thing (so the app opens links itself)
  assert.equal((await request(port, "GET", "/open-link", undefined, { "X-Ciphwren-Request": "open" })).status, 404);
  assert.equal((await openLink(port, { url: "https://example.com/" })).status, 404);
  server.kill();
  await sleep(300);
  server = await start(dir, port, ["--open-links"]);

  const asked = await request(port, "GET", "/open-link", undefined, { "X-Ciphwren-Request": "open" });
  assert.equal(asked.status, 200);
  assert.deepEqual(JSON.parse(asked.body), { enabled: true });
  // Only from the app: with its header, for its own host name, and as JSON
  assert.equal((await request(port, "GET", "/open-link", undefined, {})).status, 403);
  assert.equal((await openLink(port, { url: "https://example.com/a" }, { "X-Ciphwren-Request": "" })).status, 403);
  assert.equal((await openLink(port, { url: "https://example.com/b" }, { Host: "attacker.example.com" })).status, 403);
  assert.equal((await openLink(port, { url: "https://example.com/c" }, { "Content-Type": "text/plain" })).status, 403);
  // Only web, email and phone links, which can't be taken as options or files
  for (const url of ["file:///etc/passwd", "--help", "/etc/passwd", "javascript:alert(1)", "https://example.com/a b", "https://", "mailto:", 42, ""]) {
    assert.equal((await openLink(port, { url })).status, 400, String(url));
  }
  await sleep(500);
  assert.deepEqual(opened(dir), []);

  for (const url of ["https://en.wikipedia.org/wiki/Spreewald?a=1&b=2#x", "http://example.com/", "mailto:someone@example.com", "tel:+301234567"]) {
    assert.equal((await openLink(port, { url })).status, 204, url);
  }
  await sleep(1000);
  assert.deepEqual(opened(dir).sort(), [["http://example.com/"], ["https://en.wikipedia.org/wiki/Spreewald?a=1&b=2#x"], ["mailto:someone@example.com"], ["tel:+301234567"]]);
});

// A stand-in for GitHub's releases: /latest redirects to the latest one's tag (as `tag`), counting the
// requests
function releases(tag) {
  const server = http.createServer((req, res) => {
    server.hits++;
    if (req.url === "/releases/latest") {
      res.writeHead(302, { Location: `/releases/tag/${tag}` }).end();
    } else {
      res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>");
    }
  });
  server.hits = 0;
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("/latest-version finds the latest release's version through the redirect, once a day", async (t) => {
  const dir = setup();
  const port = 18000 + Math.floor(Math.random() * 1000);
  const github = await releases("v1.2.3");
  const url = `http://127.0.0.1:${github.address().port}/releases`;
  let server = await start(dir, port, ["--releases", url]);
  t.after(() => {
    server.kill();
    github.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const latest = async (where = "/latest-version", headers = { "X-Ciphwren-Request": "version" }) => {
    const answer = await request(port, "GET", where, undefined, headers);
    return (answer.status === 200) ? JSON.parse(answer.body).latest : answer.status;
  };

  // Only from the app: with its header, for its own host name
  assert.equal(await latest("/latest-version", {}), 403);
  assert.equal(await latest("/latest-version", { "X-Ciphwren-Request": "version", Host: "attacker.example.com" }), 403);
  // Offline: only what was found already, nothing is fetched
  assert.equal(await latest("/latest-version?offline=1"), null);
  assert.equal(github.hits, 0);

  assert.equal(await latest(), "1.2.3");
  const hits = github.hits;
  assert.equal(await latest(), "1.2.3");
  assert.equal(await latest("/latest-version?offline=1"), "1.2.3");
  assert.equal(github.hits, hits, "kept, not looked up again");

  // A tag that isn't a version
  for (const tag of ["nightly", "v1.2.3-rc1", "v1.2"]) {
    server.kill();
    await sleep(300);
    const other = await releases(tag);
    server = await start(dir, port, ["--releases", `http://127.0.0.1:${other.address().port}/releases`]);
    assert.equal(await latest(), null, tag);
    other.close();
  }

  // No network (nothing answers there)
  server.kill();
  await sleep(300);
  server = await start(dir, port, ["--releases", "http://127.0.0.1:9/releases"]);
  assert.equal(await latest(), null);

  // Left out
  server.kill();
  await sleep(300);
  server = await start(dir, port, ["--no-update-check"]);
  assert.equal(await latest(), 404);
  assert.equal(await latest("/latest-version?offline=1"), 404);
});
