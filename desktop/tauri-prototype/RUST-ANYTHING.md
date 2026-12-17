# Idea: rewriting the desktop app in Rust with rust-anything

**Status:** findings, nothing built (written 2026-12-17). The question: can
[rust-anything](https://github.com/erkamyaman/rust-anything) carry a rewrite of `ciphwren-desktop` into Rust, and is
it worth it. It builds on `NATIVE-APP.md` (toolkits, what has to be rebuilt) and `IDEA.md` (lighter options); read
those for the reasons and the RAM estimates, they aren't repeated here.

How sources are cited:

- `RA path:N` is line N of that file in rust-anything at commit `83ce49c` (2026-12-17):
  `https://github.com/erkamyaman/rust-anything/blob/83ce49c/<path>?plain=1#L<N>`.
- Local paths are relative to `~/Workspace/Ciphwren`.
- **Ran** means I ran it on 2026-12-17 and the numbers are its output.
- **[INFERENCE]** marks my own judgement, not a sourced fact.

**Update 2026-12-17:** the Tauri shell (option B) was measured, and it doesn't use less RAM: with a heavy
account it's ~40 % heavier, and its peaks are GBs higher. See `TAURI-RAM.md`.

## Verdict

| Question | Answer |
|---|---|
| (a) Possible? | Only for a small part. About 1,000 lines of plain text helpers (my estimate) can be recorded and checked: Markdown formatting, VTIMEZONE making, task quick-add, contact normalizing, bookmark URLs. The UI (19,410 lines of `.tsx`) is kept in JS by the tool's design. Sync, store and Etebase code can't cross its bridge. The iCalendar/vCard model passes ical.js objects around, so it can't cross either, unless the TypeScript is first reshaped to take and return text (details: "What I ran", "The app's modules"). |
| (b) Worthwhile? | No, not as the way to do the rewrite. The gains people want (no Chromium window, less RAM, one binary) come from replacing the shell and the UI, and the tool doesn't touch those. Speed gains don't apply: the app has no hot loop [INFERENCE: not profiled], and the tool's own FAQ says small functions are often slower across its bridge (RA `docs/faq.md:61`). The costs stay the same with or without it: the UI, 50 browser test files, and keeping the formats compatible with the Android app. |
| (c) Recommended path | 1. **Tauri shell, keep the TypeScript UI** (option B below): the cheap way to drop the Chromium window and `serve.py`, and it can be measured in a day or two. 2. Only if that is still too heavy: the **native app** of `NATIVE-APP.md`, notes first. There, use rust-anything only as a test oracle for the few text functions, never as the migration driver. 3. **Don't** port logic to Rust/WASM inside the web app: it gains nothing. [INFERENCE: the order and the judgement; the facts are below] |

### The options compared

| Option | What changes | Cost [INFERENCE] | Gain | rust-anything's part |
|---|---|---|---|---|
| A. Don't | nothing | none | none | none |
| B. Tauri shell | `web-build/` loads in a Tauri window. On Linux that's WebKitGTK ([Tauri webviews](https://v2.tauri.app/reference/webview-versions/)), not Chromium. The endpoints of `serve.py` (titles, open links, reminders; `ciphwren-desktop/CLAUDE.local.md:284`, `:330`) become Rust commands, or Tauri's [notification](https://v2.tauri.app/plugin/notification/) and [opener](https://v2.tauri.app/plugin/opener/) plugins | days to two weeks | no Chromium, no Python server or profile. Est. ~100–200 MB (`ciphwren-desktop-ideas/IDEA.md:16`, an estimate). A minimal Tauri app is under 600 KB ([Tauri](https://v2.tauri.app/start/)) | none: the UI stays TS, and the endpoints become IPC instead of HTTP, so `app record --http` replay doesn't fit them [INFERENCE] |
| C. Logic to Rust/WASM, UI stays | `bridge --kind wasm` per helper, then `enable` | weeks, plus Rust and wasm-bindgen in the Expo build | none for RAM. No hot path to speed up | the full loop, for ~1,000 lines |
| D. Native rewrite | Rust + GTK4/Qt/Slint + `etebase-rs`. The UI, sync and iCal model all written by hand | months: `NATIVE-APP.md:46` estimated weeks for a notes-only app, and the app now has five kinds of collection (`.memory/app-roles.md`) | lowest RAM (`NATIVE-APP.md:17-24`: 30–120 MB, typical figures, not measured), one binary | an oracle for the text helpers; everything else gets new tests |

## What rust-anything is

| Aspect | Fact | Source |
|---|---|---|
| Idea | Records what the original does, replays the same inputs against the Rust port, shows where they differ | RA `README.md:25` |
| Loop | `analyze`, `bridge` (crate + bindings, stubs in `src/port.rs`), `record`, port, `build`, `diff`, `gate`, `bench`, `enable` | RA `README.md:173`, RA `docs/how-it-works.md:47-70` |
| `analyze` is read-only | "flags risks without using a model or changing your code" | RA `README.md:39` |
| A unit | A folder, or a file at a package's source root. Units that import each other (at run time) become one unit | RA `DECISIONS.md:20`, `:33` |
| UI | `.tsx`/`.jsx` and code importing React stay in JS. For an Electron app "the windows stay web pages", and moving the UI to Tauri "is a separate step" | RA `DECISIONS.md:22`, RA `docs/faq.md:108-111` |
| TS bridge | napi-rs for Node code, wasm-bindgen for code that runs in browsers. Structured values cross as JSON | RA `DECISIONS.md:23`, `:42` |
| What can't cross | Functions as arguments or results, generators, `instanceof`, generics, types that hold functions. Exports that depend on `Intl` can be kept back with `--keep` | RA `docs/how-it-works.md:458-462`, RA `DECISIONS.md:66` |
| Recording | Node runs the original `.ts` sources | RA `docs/languages.md:5` |
| Clock | `record --pin-clock` (fixed `Date.now`, `new Date`, `Math.random`) is tested for napi only | RA `docs/STATUS.md:101` |
| wasm | The wasm bridge is verified on one project (x18n search). `enable` for wasm units is untested | RA `docs/STATUS.md:108`, `:16` |
| Whole apps | `app record`/`replay`/`front-door`/`lift` are for CLIs and HTTP servers. `app capture` traces "one local server". Verified on Node servers and CLIs | RA `README.md:187-199`, RA `docs/whole-apps.md:262-269`, RA `docs/STATUS.md:19-21` |
| Other languages | `app record`/`replay` run any program; the unit tools and `lift` are Rust-only | RA `docs/whole-apps.md:26-36` |
| Limits | A pass covers only the recorded inputs. Timing, memory and concurrency are not compared | RA `docs/how-it-works.md:919` and following |
| A real port | json-server took nine units, 514 HTTP cases, two adapters, a front door and a hand-ported CLI. The Maskito port did not cover the DOM side or the React bindings | RA `docs/how-it-works.md:994-1000`, RA `docs/real-world.md:959-961` |
| JS semantics | The `js-compat` crate copies V8's strings, regexes, `Date` and time zones (Node 24, ICU 78.3) for TS ports | RA `crates/js-compat/README.md:3-7` |
| Licence | MIT; generated ports belong to the user | RA `README.md:376` |
| Age and churn | Repository created 2026-11-16. 1.0.0 on 2026-11-16, 6.2.0 on 2026-12-16 (six majors in a month); 6.1.0 is the latest on crates.io (27 versions). 1,013 issues closed, 15 open on 2026-12-17. One main author (938 contributions; the next has 236) | RA `CHANGELOG.md:17`, `:5543`; GitHub API [repo](https://api.github.com/repos/erkamyaman/rust-anything), [contributors](https://api.github.com/repos/erkamyaman/rust-anything/contributors); [crates.io](https://crates.io/crates/rust-anything) |

## What I ran

All of it ran on a copy (`/tmp`, without `node_modules`; for `record` they were linked from the real repo,
read-only). The prebuilt 6.1.0 aarch64 binary's sha256 starts with `8cc614d892c6`, as in RA `docs/install.md:28`.
The real repository wasn't changed.

| Command | Result (Ran) |
|---|---|
| `analyze .` | "57 source files (23575 lines), 21 test files, 91 UI files, grouped into 25 units". 13 ready, 1 caution, 0 blocked, 11 keep. **All the app's logic and UI is one unit** (`src/Drawer.tsx`, 21,735 lines, 124 files, status `keep`: "UI code"), because `src/pim/`, `src/sync/`, `src/store/`, `src/screens/`, `src/components/`, `bookmarks.ts`, `history.ts`, `notes.ts` and others import each other. Its risks: date parsing ×211, string offsets ×123, regex ×62, `Intl` ×35, async ×403, callbacks ×195. The "Start here" picks are trivia: `externalLinks.ts`, `pasteMarkdown.ts`, `theme.ts`, `sessionKey.ts`, `logging.ts` |
| `analyze . --whole-app` | Shape "library", no entry point (the app isn't a server or CLI to the tool). 12 "keep" decisions, one per UI file. Of the dependencies only `uuid` has a good Rust fit. `date-fns`/`moment` (jiff) and `playwright-core` are partial. `ical.js`, `etebase`, `react-native`, redux and the rest are "unknown" |
| `analyze` of the logic files only (`--include src/pim/*.ts` etc.) | `src/pim/` (2,830 lines of `.ts`) is still `keep` ("ui": React hooks in `data.ts`, `notify.ts`, `format.ts`). 27 of its 111 exports can cross. `src/sync/`: "No export can be bridged" |
| `bridge <file> --force --kind napi`, file by file | see the next table |
| `record` `markdownFormat.ts` | 1,086 cases, 88% of the lines run. 75 generated cases overflow the original's stack in `wrap`/`code` |
| `record` `timezones.ts` | Generated inputs: 216 cases, only 30% of the lines (random strings aren't zone names). With the 418 names of `Intl.supportedValuesOf("timeZone")` as `--inputs`: 634 cases, 99% of the lines, 6.4 MB. Recorded under Node 24.21, ICU 78.3, tz 2026c. The app itself uses the browser's ICU [INFERENCE: so a recording can differ from what the app does] |
| `record` `duplicates.ts` | Fails: Node wants an import attribute for `src/pim/data/zones.json`, which `pim-types.ts:5` imports the way the bundler (Metro) allows |

What `bridge` lets cross, per file:

| File | Lines | Can cross | Stays in TS, and why |
|---|---:|---|---|
| `markdownFormat.ts` | 167 | `wrap`, `linePrefix`, `heading`, `code`, `link` | nothing |
| `pasteMarkdown.ts` | 99 | `htmlToMarkdown` (uses turndown) | nothing |
| `pim/timezones.ts` | 255 | `vtimezoneOf`, `knownTimezones` | nothing (but they use `Intl` and the clock) |
| `pim/duplicates.ts` | 528 | `normalEmail`, `normalPhone`, `normalName`, `contactKey`, `mergeWrites` | 8: `findDuplicates`, `mergeContacts`, … take `ContactType` |
| `pim/tasks.ts` | 135 | `priorityTitle`, `parseQuickAdd` | 6: `TaskType`, `ICAL` |
| `pim/reminders.ts` | 205 | `reminderPresets` | 5: `ICAL`, `instanceof` |
| `pim/occurrences.ts` | 316 | `startOfDay`, `addDays`, `sameDay`, `initials`, `useOccurrences` | 9: `EventType`, `ICAL` |
| `pim/pim-types.ts` | 469 | `textValue`, `numberValue`, `timezoneLoadFromName` | 6: classes extending `ICAL.Event`, the clock |
| `pim/importFiles.ts`, `collections.ts`, `data.ts`, `format.ts` | 865 | 8 small ones, among them the hooks `usePimCollections`, `useDateFormats` | 21: `Etebase` types, functions |
| `pim/recurrence.ts`, `contactRows.ts`, `historyFields.ts`, `taskEvents.ts` | 772 | none: `bridge` refuses | `ICAL`, `EventType`, `ContactType`, a function argument |
| `sync/SyncManager.ts` | 588 | none: `bridge` refuses | a class that extends, an async class, `Etebase` |
| `bookmarks.ts`, `history.ts`, `notes.ts`, `search.ts` | 851 | none: `bridge` stops | `canShare` is defined twice in the merged unit (`import-export/share.ts:3`, `share.native.ts:6`) |

[INFERENCE] `bridge` counts the React hooks (`useOccurrences`, `usePimCollections`, `useDateFormats`) as
portable. Hooks only run inside React, so these are false positives.

## The app's modules, and what the tool can check

Sizes are `wc -l` on 2026-12-17: `src/` 27,292 lines (19,410 `.tsx`, 7,882 `.ts`), `test/` 1,976 (20 test files),
`e2e/` 6,058 (50 test files), `desktop/` 1,165 (`serve.py` 399).

| Group | Files (lines) | Depends on | Can rust-anything check it? |
|---|---|---|---|
| Text helpers | `markdownFormat.ts` (167), `pasteMarkdown.ts` (99), `pim/timezones.ts` (255); parts of `pim/tasks.ts`, `pim/duplicates.ts`, `bookmarks.ts` (`withoutTracking`, `comparableUrl`, `readBookmarksHtml`, …: `src/bookmarks.ts:148-443`) | strings, `Intl` (timezones), the clock | **Yes**, the best candidates. `bookmarks.ts` first needs the `canShare` clash out of the way, and `duplicates.ts` a JSON import Node can load |
| iCalendar/vCard model | `pim-types.ts` (469), `recurrence.ts` (236), `occurrences.ts` (316), `reminders.ts` (205), `taskEvents.ts` (189), `contactRows.ts` (150), `historyFields.ts` (197), the merge in `duplicates.ts` | ical.js objects (`EventType extends ICAL.Event`: `pim-types.ts:106`, `:228`, `:421`) | **Only after a refactor** to text in, text out (e.g. `updateSeries(ics, ics) → ics`). As written, no |
| Etebase, sync, store | `sync/SyncManager.ts` (588), `store/` (1,112), `pim/data.ts` (276), `pim/collections.ts` (217), `pim/importFiles.ts` (296), `history.ts` (105), `notes.ts` (170), `cached.ts`, `pendingDeletes.tsx`, `import-export/` | `etebase`, redux, async | **No**: async and Etebase objects don't cross. Rewrite by hand on `etebase-rs` and test against the test server |
| UI | screens, widgets, navigation, Sidebar: 91 UI files, 19,410 lines `.tsx` | React Native Web, Paper, react-navigation | **No**, by design (RA `DECISIONS.md:22`) |
| Browser APIs | `localStorage` via redux-persist (`ciphwren-desktop/CLAUDE.local.md:46`); `Intl` in `timezones.ts`, `format.ts`; `window`/`document` in `externalLinks.ts`, `widgets/Markdown/copyFormatting.ts`, `import-export/pick.ts`, `save.ts` | the browser | No: `Intl` exports are kept back (`--keep`); DOM code is UI |
| Local server | `desktop/serve.py` (399) | Python, `notify-send`, `xdg-open` | In principle `app record --http`, then a Rust front door (whole apps are verified only on Node; RA `docs/STATUS.md:19-21`). In option B it becomes IPC instead |

## What a Rust desktop app needs instead

This adds what `NATIVE-APP.md` doesn't cover. It was written when the app was notes only; since then the app has
calendar, tasks and contacts too (`.memory/app-roles.md`).

### Interface toolkit (official docs only)

| Toolkit | What its docs say | Fit here [INFERENCE] |
|---|---|---|
| [Tauri 2](https://v2.tauri.app/start/) | Any web frontend; system webview (WebKitGTK on Linux, [versions](https://v2.tauri.app/reference/webview-versions/)); JS calls Rust with `invoke`; minimal app < 600 KB. Browser tests run through WebdriverIO's Tauri service ([docs](https://github.com/tauri-apps/tauri-docs/blob/v2/src/content/docs/develop/Tests/WebDriver/index.mdx)). A [localhost plugin](https://v2.tauri.app/plugin/localhost/) exists but "brings considerable security risks" | Keeps all 19k lines of UI. Risks: WebKit differences and a new login, because the login is kept per address (`CLAUDE.local.md:480`, `IDEA.md:16-17`) |
| [Slint](https://github.com/slint-ui/slint/blob/master/README.md) | Declarative `.slint` UI with logic in Rust; usable under GPLv3 among other licences | New UI; GPL is fine for this app (GPL-3.0, `ciphwren-desktop/CLAUDE.local.md:349`) |
| [egui](https://github.com/emilk/egui/blob/main/README.md) | Immediate mode. Its README: "easier to use, but less powerful", layout is harder, long scroll areas can be slow | Poor fit for long lists of notes, contacts and calendars |
| [iced](https://github.com/iced-rs/iced/blob/master/README.md) | Elm-style; "currently experimental software" | Risky for a long-lived app |
| [gtk4-rs](https://github.com/gtk-rs/gtk4-rs/blob/main/README.md) | Complete GTK 4 bindings | Already in `NATIVE-APP.md:21`; GNOME look on KDE |
| [CXX-Qt](https://github.com/KDAB/cxx-qt/blob/main/README.md) (KDAB) | Rust ⇄ C++ bindings for Qt: QObjects in Rust, built with Cargo | Qt with Rust logic: matches the KDE leaning of `NATIVE-APP.md:26-28` |
| [Dioxus](https://github.com/DioxusLabs/dioxus/blob/main/README.md) | HTML/CSS UI; on the desktop it renders in a webview, or (experimental) with WGPU | A webview again, and a rewrite of the UI too: the worst of both |

### Libraries for the logic

| Need (now) | Rust | Fact | Gap |
|---|---|---|---|
| Etebase (`etebase-js`) | `etebase-rs` 0.6.1 | Has every call the app makes: login, signup, save/restore, `fetch_token`, `change_password` (`etebase-rs/src/service.rs:108-516`); collections `list`/`list_multi`/`fetch`/`upload`/`transaction` (`:562-730`); items `list`/`fetch_multi`/`fetch_updates`/`item_revisions`/`batch`/`transaction` (`:787-1020`); chunked content (`:1024-1060`, `etebase-rs/AGENTS.md`); invitations (`:1091-1207`); members incl. `modify_access_level`, `leave` (`:1213-1270`); stokens (`src/online_managers.rs:405-444`); `pretty_fingerprint` (`src/crypto.rs:342`); a file cache with stokens (`src/fs_cache.rs:30-98`); the error kinds the app checks (`src/error.rs:30-41`). The app's calls: `SyncManager.ts:65`, `:97`, `pim/collections.ts:200`, `:210`, `widgets/PrettyFingerprint.tsx:14`, `sessionKey.ts:29` | "The API is fully synchronous" (`etebase-rs/AGENTS.md:17`), so a UI needs a worker thread [INFERENCE] |
| iCalendar + vCard (ical.js) | [calcard](https://github.com/stalwartlabs/calcard) | Parses and writes iCalendar and vCard, expands RRULEs; the repo is archived, development moved into the Stalwart repo | No VTIMEZONE making |
| | [icalendar](https://github.com/hoodie/icalendar-rs) | RFC 5545 builder and parser; RRULE through `rrule` | iCalendar only |
| | [rrule](https://github.com/fmeringdal/rust-rrule) | RFC 5545 RRULE, RDATE, EXDATE; time zones limited to chrono-tz's | expansion only |
| | [ical](https://github.com/Peltoche/ical-rs) | Parser for iCalendar and vCard | parser only |
| VTIMEZONE from `Intl` (`timezones.ts`, `CLAUDE.local.md:222-231`) | [jiff](https://docs.rs/jiff/latest/jiff/tz/struct.TimeZone.html) | `TimeZone::following` iterates over a zone's transitions (jiff 1.1.1) | Port `vtimezoneOf` on it; rust-anything can check it (recorded above) |
| Markdown viewer | [pulldown-cmark](https://github.com/pulldown-cmark/pulldown-cmark), [comrak](https://github.com/kivikakk/comrak) | CommonMark with GFM tables, task lists, strikethrough; comrak passes 652/652 CommonMark and 670/670 GFM tests | The editor comes from the toolkit |
| HTML → Markdown paste (turndown) | [htmd](https://github.com/letmutex/htmd) | Modelled on turndown.js, passes its tests | — |

**The formats are the real contract** [INFERENCE: the conclusion; the rules are sourced]. ical.js decides details
that other apps read:

- a note's pin and meta keys (`CLAUDE.local.md:199-204`), shared with the Android notes app;
- bookmarks' `savedFrom` and the tracking-parameter list kept the same as `ciphwren-notes` (`:262`, `:271`);
- reminders as ical4android reads them (`:245`);
- task ↔ event links (`:127`), changed times of repeating events (`:234`), vCard property groups (`:253`).

None of the crates above says it keeps unknown properties and property groups the way ical.js does. A port has to
prove that against recorded ical.js output. rust-anything can do that only for functions that take and return text.

## The costs, either way

| Cost | Size | Does rust-anything reduce it? |
|---|---|---|
| A new UI | 19,410 lines of `.tsx`, the designs on the canvas | No (RA `DECISIONS.md:22`) |
| Browser tests | 50 Playwright files, run in Chromium (`CLAUDE.local.md:430`, split in 3 in CI, `:452`) | No. With Tauri they need WebdriverIO; with a native app, new tests (`NATIVE-APP.md:48`) |
| Keeping in step with `ciphwren-notes`/`ciphwren-web` | Code is copied, not shared (`.memory/app-roles.md`): `bookmarks.ts`, the tracking list; `duplicates.ts` is written so ciphwren-web can reuse it (`CLAUDE.local.md:143`) | No: a Rust desktop app ends the copying |
| The tool's maturity | a month old, six majors, wasm paths partly untested, `--pin-clock` napi only (table above) | — |

## When starting

- Don't start unless the user asks. Option B (Tauri) first: load `web-build/` in a Tauri window, put `serve.py`'s
  three endpoints in Rust, and measure the RAM against the 520 MB (`IDEA.md:7`) before deciding anything else.
- For rust-anything (any option), run it on a copy, never in the repository: `analyze` and `bridge` write
  `rust/` into the tree they're given.
  - Pick units with `bridge <root> <file> --kind napi`.
  - Give `record` real inputs (`--inputs`): zone names, real Markdown, real vCards from the test server.
  - Use `--pin-clock` for anything that reads the clock.
  - Make `pim-types.ts`'s JSON import loadable by Node first.
- The user's server domain must never be in a repository (placeholders like `etebase.example.com`). Test against the
  local test server (`127.0.0.1:3735`), never the real one.
