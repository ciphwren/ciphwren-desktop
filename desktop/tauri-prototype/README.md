# PROTOTYPE, throwaway: Ciphwren Desktop in a Tauri window

Question: does the web build in a Tauri window (WebKitGTK) use less RAM than the Chromium app
window the launcher opens? Not the app; nothing here is used by the release.

- `src/main.rs`: a Tauri 2 window with the web build embedded from `site/`. It serves it on
  `http://localhost:8096` (`tauri-plugin-localhost`), because Etebase servers allow only http(s)
  origins (`allow_origin_regex="https?://.*"` in ciphwren-server's `etebase_server/fastapi/main.py`), so
  they refuse Tauri's own `tauri://localhost` (login fails with "Network request failed"). The
  endpoints of `serve.py` (bookmark titles, opening links, reminders) aren't ported.
- `bench/bench.py`: runs the same scenario (`bench/bench.js`, added to the web build) in both
  windows and sums the PSS of each window's processes at every phase.
- `bench/seed-large.js`: a heavy account (6,000 items) on the local test server.

Needs `webkit2gtk4.1-devel` (`sudo dnf install webkit2gtk4.1-devel`), the local test server
(`~/Workspace/Ciphwren/test-server.sh start`), and the accounts (`e2e/seed.js` with
`E2E_USER=ram-bench E2E_PASSWORD=ram-bench-password`, and `node bench/seed-large.js`).

```
./bench/bench.py prepare [web-build] # site/: a web build (default: the installed one) + bench.js
cargo build --release
./bench/bench.py run tauri chromium --runs 3 --user ram-bench-large
./bench/bench.py run tauri chromium --runs 1 --settle 5 --detail --user ram-bench-large   # per section, with DOM size
```

The windows open on the screen; leave them alone while it runs. Results: `bench/results/*.json`.
