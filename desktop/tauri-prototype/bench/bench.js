// PROTOTYPE, throwaway: the scenario the RAM comparison runs in both windows (bench.py adds this
// script to the web build). In a new profile ("fresh") it logs in to the test account; reopened
// with that profile ("reopen") it's logged in already. Then it waits for the sync, goes through every
// section and opens a note, and at each step asks bench.py (on 127.0.0.1:8099) to measure; the
// measuring happens while this waits, so the page is idle then.
(async () => {
  const server = "http://127.0.0.1:8099";
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shown = (e) => e.offsetParent !== null;
  const find = (selector) => [...document.querySelectorAll(selector)].find(shown);
  const byText = (re) => [...document.querySelectorAll("div, span, a")].filter(shown).find((e) => (e.children.length === 0) && re.test(e.textContent.trim()));
  const waitFor = async (what, fn, ms = 60000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
      const found = fn();
      if (found) {
        return found;
      }
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const press = (e) => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const Event = type.startsWith("pointer") ? PointerEvent : MouseEvent;
      e.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, view: window, button: 0, pointerId: 1, isPrimary: true }));
    }
  };
  const fill = (e, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, value);
    e.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const alt = (digit) => document.body.dispatchEvent(new KeyboardEvent("keydown", { code: `Digit${digit}`, key: String(digit), altKey: true, bubbles: true, cancelable: true }));
  const logged = [];
  const log = (...args) => logged.push(args.map(String).join(" ").slice(0, 300));
  const consoleError = console.error;
  console.error = (...args) => {
    log("console.error:", ...args);
    consoleError(...args);
  };
  window.addEventListener("error", (e) => log("error:", e.message));
  window.addEventListener("unhandledrejection", (e) => log("rejection:", e.reason));
  try {
    const config = await fetch(`${server}/config`).then((r) => r.json());
    const session = await waitFor("the login screen or the sidebar", () => (find('[aria-label="Advanced settings"]') && "fresh") || (find('[aria-label^="Sync"]') && "reopen"));
    if (session !== config.session) {
      throw new Error(`expected the ${config.session} session, found the ${session} one`);
    }
    // (with the time since the page started loading, e.g. how long the sync took)
    // (and the size of the page: all of its elements, and the note rows, whose labels end in a note's name)
    const dom = () => `&elements=${document.getElementsByTagName("*").length}&rows=${document.querySelectorAll('[aria-label*=" note "], [aria-label="Welcome"]').length}`;
    const mark = (phase) => fetch(`${server}/mark?phase=${session}-${phase}&seconds=${(performance.now() / 1000).toFixed(1)}${dom()}`).then((r) => r.text());
    if (session === "fresh") {
      await mark("login-screen");
      press(find('[aria-label="Advanced settings"]'));
      await sleep(500);
      fill(await waitFor("the user name field", () => find('input[aria-label="Username"]')), config.user);
      fill(find('input[aria-label="Password"]'), config.password);
      fill(find('input[aria-label="Server URL"]'), config.server);
      await sleep(300);
      press([...document.querySelectorAll('[role="button"]')].filter(shown).find((e) => /^log in$/i.test(e.textContent.trim())));
      await waitFor("the sidebar after logging in", () => find('[aria-label^="Sync"]'));
    }
    // (the sync button is disabled while it syncs)
    await sleep(3000);
    await waitFor("the end of the sync", () => !document.querySelector('[aria-label^="Sync"][aria-disabled="true"]'), 300000);
    await mark("synced");
    await sleep(10000);
    for (const section of [1, 2, 3, 4, 5]) {
      alt(section);
      await sleep(4000);
      if (config.detail) {
        await mark(`section-${section}`);
      }
    }
    alt(3);
    // (seed.js's note, or one of seed-large.js's)
    press(await waitFor("a note", () => byText(/^(Welcome|\w+ note \d+)$/)));
    await sleep(4000);
    alt(1);
    await sleep(4000);
    await mark("visited");
    if (session === "reopen") {
      await sleep(100000);
      await mark("idle-2min");
    }
    await fetch(`${server}/done`);
  } catch (e) {
    const page = document.body.innerText.replace(/\s+/g, " ").slice(0, 600);
    const message = [String(e), e && e.stack, `at ${location.href}`, `page: ${page}`, ...logged].join("\n");
    await fetch(`${server}/error?message=${encodeURIComponent(message)}`);
  }
})();
