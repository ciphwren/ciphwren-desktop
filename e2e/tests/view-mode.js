// Notes in the viewer, in one session (logged in through the form, with the test server's URL) but
// for dark mode:
// - login: the test server is accepted and the app opens on the calendar, the menu shows the server.
//   Which server URLs are refused is checked without a browser: test/serverUrl.test.js.
// - view mode: saved notes open in the viewer (showing their text), new empty notes in the editor,
//   long words are broken, and old "Last used" settings are migrated to the viewer.
// - markdown: notes are rendered as Markdown (heading, bold, task checkboxes).
// - helpers: the helpers really fail when a note doesn't open in the viewer or doesn't show its content.
// - dark mode (its own session, dark before the app starts): the notebook line under the title of a
//   note (narrow screens) is dark too, not white text on the light background of the screens behind it.
const { launch, session, run, check, api, unique, config } = require("../lib");
run(async () => {
  const n = unique();
  await api.addNote("My Notes", "View A " + n, "first saved note");
  await api.addNote("My Notes", "View B " + n, "second saved note");
  const long = "Long" + "x".repeat(600) + "End";
  await api.addNote("My Notes", "View long " + n, "before " + long + " after\n\n- in a list " + long);
  const markdown = "Markdown " + n;
  await api.addNote("My Notes", markdown, "# Heading\n\nSome **bold** text.\n\n- [ ] a task\n- [x] done task");
  const helpers = "Helpers check " + n;
  await api.addNote("My Notes", helpers, "the content of the note");
  const notebook = "Dark " + n;
  await api.addNote(notebook, "Night " + n, "a note in dark mode");
  const b = await launch();
  const A = await session(b, "A");

  // Login through the form (the helper fills it in), with the test server's URL
  await A.login();
  check("the test server is accepted, and the app opens on the calendar", A.landedOn === "/calendar", A.landedOn);
  check("its notes are there", await A.has(markdown));
  // The menu says which server the account is on (with http://, as the test server isn't encrypted)
  await A.btn(/^main menu$/i).click(); await A.settle(1000);
  const server = await A.p.locator('[aria-label^="Server: "] >> visible=true').first().getAttribute("aria-label").catch(() => "");
  check("the menu shows the server", server === `Server: ${config.serverUrl.replace(/\/+$/, "")}` &&
    await A.p.getByText(config.serverUrl.replace(/\/+$/, ""), { exact: true }).locator("visible=true").count() === 1, server);
  await A.p.keyboard.press("Escape"); await A.p.mouse.click(1000, 400); await A.settle(800);

  // VIEW only when the viewer shows the note's text, EDIT when the editor is shown
  const mode = async () => {
    if (await A.p.locator("textarea >> visible=true").count() > 0) return "EDIT";
    return (await A.viewerText()).trim() ? "VIEW" : "NOTHING SHOWN";
  };
  await A.open("View A " + n);
  check("a saved note opens in the viewer", (await mode()) === "VIEW");
  check("showing its text", (await A.viewerText()).includes("first saved note"));
  await A.btn(/^view mode$/i).click(); await A.settle(1000);
  check("it can be switched to the editor", (await mode()) === "EDIT");
  await A.back(); await A.open("View A " + n);
  check("reopened after using the editor, it's in the viewer again", (await mode()) === "VIEW");
  await A.back(); await A.open("View B " + n);
  check("another saved note opens in the viewer too", (await mode()) === "VIEW" && (await A.viewerText()).includes("second saved note"));
  await A.back();

  // A word longer than the line is broken, rather than making the note wider than the window
  await A.open("View long " + n);
  check("a note with a very long word opens in the viewer", (await mode()) === "VIEW" && (await A.viewerText()).includes(long.slice(0, 50)));
  const widths = await A.p.evaluate(() => {
    const viewer = document.querySelector("[data-testid=note-viewer]");
    return { page: document.documentElement.scrollWidth, window: window.innerWidth, viewer: viewer.getBoundingClientRect().right, viewerScroll: viewer.scrollWidth, viewerWidth: viewer.clientWidth };
  });
  check("and it stays within the window", widths.page <= widths.window && widths.viewer <= widths.window && widths.viewerScroll <= widths.viewerWidth, widths);
  await A.back();
  await A.createNote("View new " + n);
  check("a new (empty) note opens in the editor", (await mode()) === "EDIT");
  await A.back();

  // Markdown is rendered
  await A.open(markdown); await A.settle(1500);
  const shown = await A.viewerText();
  check("the heading is rendered", /^Heading$/m.test(shown), shown);
  check("bold is rendered, without the asterisks", shown.includes("Some bold text.") && !shown.includes("**"));
  check("the tasks are checkboxes", (await A.p.locator('[data-testid="note-viewer"] [role=checkbox] >> visible=true').count()) === 2);
  await A.back();

  // The helpers fail when they should
  await A.open(helpers);
  check("helpers: a saved note shows its text in the viewer", (await A.viewerText()).includes("the content of the note"));
  check("helpers: noteText reads the note", (await A.noteText()) === "the content of the note");
  // The viewer shows nothing
  await A.p.evaluate(() => { document.querySelector('[data-testid="note-viewer"]').innerHTML = ""; });
  let error = await A.noteText().then(() => null, (e) => e.message);
  check("helpers: noteText fails when the viewer shows nothing", !!error && error.includes("the viewer showed"), error);
  // A saved note is open in the editor
  await A.back(); await A.open(helpers);
  await A.btn(/^view mode$/i).click(); await A.settle(800);
  error = await A.editor().then(() => null, (e) => e.message);
  check("helpers: editor fails when a saved note is in the editor", !!error && error.includes("opened in the editor"), error);
  error = await A.viewerText().then(() => null, (e) => e.message);
  check("helpers: viewerText fails when there's no viewer", !!error && error.includes("did not open in the viewer"), error);
  await A.btn(/^view mode$/i).click(); await A.wait(500);
  await A.back();

  // Settings saved by older versions, with the old default "Last used", are changed to the viewer
  const old = JSON.parse((await A.idb())["persist:settings"]);
  const vs = JSON.parse(old.viewSettings); vs.defaultViewMode = "last"; vs.lastViewMode = false; old.viewSettings = JSON.stringify(vs);
  old._persist = JSON.stringify({ version: 1, rehydrated: true });
  await A.idb({ "persist:settings": JSON.stringify(old) });
  await A.p.reload(); await A.settle(7000);
  const s = JSON.parse((await A.idb())["persist:settings"]);
  const after = { defaultViewMode: JSON.parse(s.viewSettings).defaultViewMode, version: JSON.parse(s._persist).version };
  check("old settings with \"Last used\" are migrated to the viewer", after.defaultViewMode === "viewer" && after.version === 3, after);
  await A.open("View A " + n);
  check("and saved notes open in the viewer", (await mode()) === "VIEW");
  await A.back();

  // Dark mode: a session of its own, dark before the app starts
  await A.ctx.close();
  const D = await session(b, "D");
  await D.p.emulateMedia({ colorScheme: "dark" });
  await D.login();
  await D.home(); await D.openNotebook(notebook);
  await D.open("Night " + n);
  check("dark mode: the note opens and shows its text", (await D.viewerText()).includes("a note in dark mode"));
  // The color of the notebook's name and the one shown behind it (of the first ancestor that has one)
  const colors = await D.p.locator('[aria-label^="Notebook: "] >> visible=true').first().evaluate((el) => {
    const text = getComputedStyle(el.querySelector('[dir="auto"]') || el).color;
    let bg = "rgba(0, 0, 0, 0)";
    for (let e = el; e && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); e = e.parentElement) {
      bg = getComputedStyle(e).backgroundColor;
    }
    return { text, bg };
  });
  // Relative luminance, as in WCAG
  const lum = (c) => {
    const [r, g, bl] = c.match(/[\d.]+/g).slice(0, 3).map((x) => {
      const v = Number(x) / 255;
      return (v <= 0.03928) ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(colors.text), lum(colors.bg)].sort((x, y) => y - x);
  const contrast = (hi + 0.05) / (lo + 0.05);
  check("dark mode: the notebook line's text can be read on its background", contrast >= 4.5, { ...colors, contrast: contrast.toFixed(2) });
  check("dark mode: and the background is dark", lum(colors.bg) < 0.1, colors);
  await b.close();
});
