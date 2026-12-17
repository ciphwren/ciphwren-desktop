# Measured: the desktop app in a Tauri window vs the Chromium window

**Status:** measured 2026-12-17, prototype only (nothing in the release). Option B of `RUST-ANYTHING.md`
("Tauri shell, keep the TypeScript UI"). Question: does it use less RAM than the Chromium app window?

**Answer: no.** Tauri (WebKitGTK 2.54.3) saves ~200 MiB of browser processes, but WebKit's page process
uses far more memory for this app than Chromium's renderer. It's a tie with little data. With a heavy
account it uses ~40 % more when idle, and its peaks are 2–3 GB higher.

## What was measured

- Prototype: this folder, `desktop/tauri-prototype/` on the branch `prototype/tauri-ram` (`README.md` says how to
  run it; results in `bench/results/`). A copy of `~/Workspace/Ciphwren/ciphwren-desktop-ideas/TAURI-RAM.md`.
  Tauri 2.13.1 with `tauri-plugin-localhost`, the installed release's web build (0.3.0) embedded. The binary
  is 6.5 MB. The endpoints of `serve.py` (bookmark titles, opening links, reminders) aren't ported.
- Chromium: `chromium-browser --app=…` with the launcher's own flags (`PROFILE=own`, `LOW_MEMORY=1`,
  `desktop/ciphwren-desktop`), and serve.py.
- The same scenario in both (`bench/bench.js`, added to the web build): log in, wait for the sync to
  end, Alt+1…Alt+5 through every section, open a note, back to the calendar. Then close the window and open
  it again with the same profile, logged in (**reopen**: the everyday case), repeat, and idle 2 minutes.
  Each measurement is taken 20 s after the step, with the page idle.
- Memory: the sum of PSS (`/proc/<pid>/smaps_rollup`) over every process of the window. PSS splits shared
  pages between the processes sharing them, so the sum is what the app adds to RAM. Each run starts from a
  new profile. Runs alternate between the two windows.
- Accounts on the local test server: `ram-bench` (`e2e/seed.js`, ~30 items) and `ram-bench-large`
  (`bench/seed-large.js`: 1,500 notes, 2,000 events, 500 tasks, 1,000 contacts, 1,000 bookmarks).
- Machine: Fedora Asahi, aarch64, 16K pages, Wayland. GPU memory isn't in the numbers: the Asahi
  driver has no `drm-*` fdinfo. Only what's mapped into the processes is counted.

## Results (MiB of PSS, median of 3 runs)

Heavy account (`ram-bench-large`):

| Step | Chromium (+ serve.py) | Tauri | Of which page process: Chromium / WebKit |
|---|---:|---:|---:|
| Login screen | 484 + 21 | 299 | 119 / 198 |
| First login, synced | 832 + 21 | 854 | 494 / 739 |
| First login, every section visited | 1,254 + 21 | **3,802** | 913 / 3,687 |
| Reopened, synced | 506 + 19 | 344 | 184 / 236 |
| Reopened, every section visited | 510 + 19 | **729** | 188 / 622 |
| Reopened, idle 2 min | 510 + 19 | **728** | 187 / 622 |

Sample account (`ram-bench`; Chromium 2 runs):

| Step | Chromium (+ serve.py) | Tauri |
|---|---:|---:|
| Login screen | 480 + 20 | 305 |
| First login, every section visited | 750 + 20 | 833 |
| Reopened, every section visited | 472 + 20 | 426 |
| Reopened, idle 2 min | 472 + 20 | 414 |

The runs vary little: within 10 MiB, except one Chromium run (+80 MiB idle) and Tauri on the sample
account (403–460).

Where the memory goes, heavy account, reopened and idle:

| | Chromium | Tauri |
|---|---:|---:|
| Browser / app process | 161 | 86 |
| GPU process | 58 | (none) |
| Network + storage processes | 63 | 24 |
| Zygotes | 35 | (none) |
| serve.py | 19 | (none) |
| **Fixed cost** | **336** | **110** |
| **Page process** | **187** | **622** |

### Peaks: the notes list

Measuring after each section (heavy account, 1 run each, `--detail`) shows where WebKit's peaks come from:

| After | Chromium, first login | Tauri, first login | Chromium, reopened | Tauri, reopened |
|---|---:|---:|---:|---:|
| Calendar (Alt+1) | 836 | 848 | 507 | 344 |
| Tasks (Alt+2) | 904 | 1,028 | 484 | 346 |
| **Notes (Alt+3)** | 922 | **3,245** | 570 | **2,313** |
| Bookmarks (Alt+4) | 1,520 | 3,571 | 549 | 859 |
| Contacts (Alt+5) | 1,935 | 3,532 | 544 | 832 |

Opening the notes list with 1,500 notes adds ~2 GB in WebKit and ~90 MiB in Chromium. **It isn't the
decrypting:** the list decrypts only the rows it renders, for their previews (`useNotePreview`,
`src/components/NoteList.tsx:90`). A build with the previews switched off peaked the same in WebKit (2,211
against 2,281 MiB, reopened, 1 run each). **WebKit renders far more of the list:** 4 s after opening it the page
had 9,257 elements, 880 of them labelled with a note's name, against 1,627 and 116 in Chromium (same
build, same account). The list is a `FlatList` (`src/components/NotesColumn.tsx:306`, default `windowSize`);
why its virtualization keeps so many more rows in WebKit wasn't found. After the next section the elements
go back to ~470 and WebKit to ~840 MiB.

Every note *is* decrypted by `useNoteSearch` (`src/search.ts:58`): when searching, on the Search screens,
and on every contact's page (`src/pim/ContactsScreen.tsx:102`, notes mentioning the contact). Each use
builds its own MiniSearch index, which stores the content again.

## Other findings

- **`tauri://` is refused by Etebase servers.** On Linux, Tauri serves the app from `tauri://localhost`.
  The server's CORS allows only `https?://.*` origins (`ciphwren-server/etebase_server/fastapi/main.py:83`), and
  the hosted server behaves the same (checked with an `OPTIONS` request: 400 for `tauri://localhost`, 200
  for `http://tauri.localhost`). So login fails with "Network request failed". There are three ways round it:
  serve the app on `http://localhost:<port>` (what the prototype does), make the HTTP requests from Rust
  (`tauri-plugin-http`), or change the CORS rule. Changing the rule doesn't help people on their own
  servers, which run EteSync's code.
- The first login costs memory in both windows (Chromium +270, WebKit +490 MiB on the sample account).
  That's the key derivation and the first full sync [INFERENCE]. Reopening drops it.
- A new origin means a new login: the session is kept per address (`ciphwren-desktop/CLAUDE.local.md`).

## What follows

- A Tauri shell isn't worth doing to save RAM: with real amounts of data, WebKitGTK makes it heavier.
  Its other gains still hold (no Python server, no browser profile, one 6.5 MB binary, a real window),
  but they don't need Tauri.
- The large cost is the page itself: ~190 MiB in Chromium and ~620 MiB in WebKit for the same app.
  In Chromium the notes list is cheap (~60 rows decrypted). What decrypts every note is the search
  (`useNoteSearch`), including each contact's page. WebKit's 2 GB peak comes from the list rendering
  hundreds of rows, not from decrypting.
- To go below ~500 MiB, the options left are `IDEA.md` (file sync, ~30–60 MB) or `NATIVE-APP.md`.
