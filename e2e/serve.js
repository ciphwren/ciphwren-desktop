// Serves the web build of the app (default: ../web-build) on port 8766, with every unknown path
// answered by index.html, so that the app's own URLs (e.g. /settings/about) work when loaded directly.
// /bookmark-title reads the title of a web page, /reminders takes the reminders, and /open-link takes the
// links to open in the default browser, like desktop/serve.py does (with --open-links, which the install
// uses by default; OPEN_LINKS=0 leaves it out). /latest-version is a stand-in for desktop/serve.py's
// (which looks up the latest release): it answers LATEST_VERSION (default 99.0.0), and counts the
// requests that would have contacted GitHub (GET /latest-version-asked).
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve(process.argv[2] || path.join(__dirname, "..", "web-build"));
const port = Number(process.env.PORT || 8766);
// (read from desktop/serve.py, which the installed app is served by)
const csp = fs.readFileSync(path.join(__dirname, "..", "desktop", "serve.py"), "utf8")
  .match(/^CSP = "; ".join\(\[([\s\S]*?)\]\)/m)[1]
  .split("\n").map((x) => x.trim()).filter((x) => x.startsWith("\"")).map((x) => JSON.parse(x.replace(/,$/, ""))).join("; ");
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".ttf": "font/ttf", ".svg": "image/svg+xml" };
// The title of a web page (its og:title, or else its <title>), as desktop/serve.py reads it
async function pageTitle(url) {
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Ciphwren Desktop bookmarks)" }, signal: AbortSignal.timeout(10000) });
  const text = (await response.text()).slice(0, 300000);
  const m = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(text) || /<title[^>]*>([^<]*)<\/title>/i.exec(text);
  const entities = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", "#39": "'" };
  return (m) ? m[1].replace(/&(\w+|#\d+);/g, (all, x) => entities[x] ?? all).replace(/\s+/g, " ").trim() || null : null;
}

// The reminders the app handed over last (POST /reminders, as desktop/serve.py takes them), which the
// tests read with GET /reminders
let reminders = null;
// The links the app asked to open (POST /open-link), which the tests read with GET /opened-links
const openedLinks = [];
const openLinks = process.env.OPEN_LINKS !== "0";
const latestVersion = process.env.LATEST_VERSION || "99.0.0";
let latestAsked = 0;

http.createServer(async (req, res) => {
  if (req.url === "/reminders") {
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ reminders }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    if ((req.method !== "POST") || (req.headers["x-ciphwren-request"] !== "reminders")) {
      res.writeHead(403).end();
      return;
    }
    reminders = JSON.parse(Buffer.concat(chunks).toString()).reminders;
    res.writeHead(204).end();
    return;
  }
  if (req.url === "/open-link") {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    if (!openLinks) {
      res.writeHead(404).end();
    } else if (req.headers["x-ciphwren-request"] !== "open") {
      res.writeHead(403).end();
    } else if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ enabled: true }));
    } else {
      const url = JSON.parse(Buffer.concat(chunks).toString()).url;
      if ((typeof url !== "string") || !/^(https?:\/\/[^/]|mailto:.|tel:.)/i.test(url)) {
        res.writeHead(400).end();
        return;
      }
      openedLinks.push(url);
      res.writeHead(204).end();
    }
    return;
  }
  if ((req.url === "/latest-version") || (req.url === "/latest-version?offline=1")) {
    if (req.headers["x-ciphwren-request"] !== "version") {
      res.writeHead(403).end();
      return;
    }
    const offline = req.url.endsWith("offline=1");
    latestAsked += (offline) ? 0 : 1;
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ latest: (offline) ? null : latestVersion }));
    return;
  }
  if (req.url === "/latest-version-asked") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(latestAsked));
    return;
  }
  if (req.url === "/opened-links") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(openedLinks));
    return;
  }
  if (req.url.startsWith("/bookmark-title?")) {
    const url = new URL(req.url, "http://localhost").searchParams.get("url") || "";
    if ((req.headers["x-ciphwren-request"] !== "title") || !/^https?:/i.test(url)) {
      res.writeHead(403).end();
      return;
    }
    const title = await pageTitle(url).catch(() => null);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ title }));
    return;
  }
  let f = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    f = path.join(root, "index.html");
  }
  // The same security headers as desktop/serve.py, so that the tests run under its policy
  res.writeHead(200, {
    "Content-Type": types[path.extname(f)] || "application/octet-stream",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  });
  fs.createReadStream(f).pipe(res);
}).on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`port ${port} is taken: another e2e server is running (ciphwren-notes uses 8765, desktop 8766); set PORT/E2E_APP_URL`);
    process.exit(1);
  }
  throw e;
}).listen(port, "127.0.0.1", () => console.log(`Serving ${root} on http://localhost:${port}`));
