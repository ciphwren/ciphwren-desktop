// Clicking a note opens it in the editor (but not selecting its text, or ticking a checkbox), and
// the editor's bar formats the Markdown around the selection, where Markdown reads it (a whole line's
// strikethrough is struck through in the viewer), and the bar's Done button goes back to the viewer.
// Narrow screens only: the viewer, the click that edits and the bar are the same code on wide ones
// (which have no Done button), and edit-exit.js checks that a click edits on wide screens. Then, in a
// wide session: the bar's buttons have keyboard shortcuts (ctrl+B for bold, …) that undo takes back;
// "`" puts the selection in code instead of typing over it; and text pasted with its formatting (from
// a web page) is put in as Markdown.
const { launch, session, run, check, api, unique } = require("../lib");
run(async () => {
  const n = unique();
  const name = "Formatting " + n;
  await api.addNote("My Notes", name, "make this bold\nsecond line\n- [ ] a task");
  await api.addNote("My Notes", "Shortcuts " + n, "make this bold\nsecond line");
  const b = await launch();
  const tag = "narrow";
  const A = await session(b, tag);
  await A.login();
  const textarea = A.p.locator('textarea[aria-label="Content"] >> visible=true');
  const inEditor = async () => (await textarea.count()) > 0;
  const server = () => api.noteContent("My Notes", name);
  // Selects text in the editor, as from..to, and returns what's selected after a formatting button
  const select = (from, to) => textarea.evaluate((el, [a, b]) => { el.focus(); el.setSelectionRange(a, b); }, [from, to]);
  const selected = () => textarea.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
  const press = async (label) => { await A.p.getByRole("button", { name: label, exact: true }).locator("visible=true").first().click(); await A.wait(400); };

  await A.open(name);
  check(`${tag}: the note opens in the viewer`, (await A.viewerText()).includes("make this bold") && !(await inEditor()));

  // Selecting text doesn't open the editor
  const paragraph = A.p.locator('[data-testid="note-viewer"] >> text=second line').first();
  await paragraph.selectText(); await A.wait(300);
  await paragraph.click({ clickCount: 3 }); await A.settle(800);
  check(`${tag}: selecting text stays in the viewer`, !(await inEditor()));

  // Neither does ticking a checkbox, which changes the note
  const checkbox = A.p.locator('[data-testid="note-viewer"] [role="checkbox"] >> visible=true').first();
  await checkbox.click(); await A.settle(1500);
  check(`${tag}: ticking a checkbox stays in the viewer`, !(await inEditor()));
  check(`${tag}: and ticks it`, (await checkbox.getAttribute("aria-checked")) === "true");

  // A click does
  await A.p.evaluate(() => window.getSelection()?.removeAllRanges());
  await A.p.locator('[data-testid="note-viewer"] >> text=make this bold').first().click(); await A.settle(1500);
  check(`${tag}: clicking the note opens the editor`, await inEditor());
  check(`${tag}: with the formatting bar`, await A.p.getByRole("toolbar", { name: "Formatting" }).locator("visible=true").count() === 1);
  check(`${tag}: and the cursor in the note`, await A.p.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Content");

  // Bold around the selection, and off again
  const start = "make ".length;
  await select(start, start + "this".length);
  await press("Bold");
  check(`${tag}: bold puts ** around the selection`, (await textarea.inputValue()).startsWith("make **this** bold") && (await selected()) === "this");
  await press("Bold");
  check(`${tag}: pressed again it takes them away`, (await textarea.inputValue()).startsWith("make this bold"));
  await press("Italic");
  check(`${tag}: italic puts _ around it`, (await textarea.inputValue()).startsWith("make _this_ bold"));

  // Lines: a checklist, a heading
  const second = (await textarea.inputValue()).indexOf("second line");
  await select(second + 3, second + 3);
  await press("Checklist");
  check(`${tag}: checklist makes the line a task`, (await textarea.inputValue()).includes("\n- [ ] second line\n"));
  await select(0, 0);
  await press("Heading");
  check(`${tag}: heading makes the line a heading`, (await textarea.inputValue()).startsWith("# make _this_ bold"));

  // Strikethrough of a whole line, chosen with its line break (as three clicks do): the markers go
  // around its text, after the task's marker, where Markdown reads them
  const line = (await textarea.inputValue()).indexOf("- [ ] second line");
  await select(line, line + "- [ ] second line\n".length);
  await press("Strikethrough");
  check(`${tag}: strikethrough of a whole line goes around its text`, (await textarea.inputValue()).includes("\n- [ ] ~~second line~~\n"), await textarea.inputValue());

  // Done goes back to the viewer, which shows it formatted
  await A.p.getByRole("button", { name: "Done editing", exact: true }).locator("visible=true").click(); await A.settle(1000);
  check(`${tag}: Done goes back to the viewer`, !(await inEditor()) && (await A.p.getByRole("toolbar", { name: "Formatting" }).locator("visible=true").count()) === 0);
  check(`${tag}: the viewer shows the heading and the tasks`, await A.p.locator('[data-testid="note-viewer"] [role="checkbox"] >> visible=true').count() === 2 &&
    (await A.viewerText()).includes("make this bold"));
  const decoration = await A.p.locator('[data-testid="note-viewer"] >> text=second line').first()
    .evaluate((el) => getComputedStyle(el).textDecorationLine);
  check(`${tag}: and the struck line struck through`, decoration.includes("line-through"), decoration);

  // Leaving the note uploads it
  await A.back(); await A.settle(6000);
  const saved = await server();
  check(`${tag}: the ticked task and the formatting are saved to the server`, saved === "# make _this_ bold\n- [ ] ~~second line~~\n- [x] a task", JSON.stringify(saved));

  await A.ctx.close();

  // Wide screens: the bar's keyboard shortcuts, "`" and pasting formatted text
  const shortcuts = "Shortcuts " + n;
  const W = await session(b, "wide", { width: 1280, height: 800 });
  await W.login();
  const wideTextarea = W.p.locator('textarea[aria-label="Content"] >> visible=true');
  const wideSelect = (from, to) => wideTextarea.evaluate((el, [a, b]) => { el.focus(); el.setSelectionRange(a, b); }, [from, to]);
  const wideSelected = () => wideTextarea.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
  const value = () => wideTextarea.inputValue();

  await W.open(shortcuts);
  await W.p.locator('[data-testid="note-viewer"] >> text=make this bold').first().click(); await W.settle(1500);
  check("wide: the bar has no Done button (the view mode button is in the bar at the top)",
    await W.p.getByRole("button", { name: "Done editing", exact: true }).locator("visible=true").count() === 0);

  await wideSelect(5, 9);
  await W.p.keyboard.press("Control+b"); await W.wait(300);
  check("wide: ctrl+B makes the selection bold", (await value()).startsWith("make **this** bold") && (await wideSelected()) === "this", await value());
  await W.p.keyboard.press("Control+z"); await W.wait(300);
  check("wide: undo takes it back", (await value()).startsWith("make this bold"), await value());
  await wideSelect(5, 9);
  await W.p.keyboard.press("Control+i"); await W.wait(300);
  check("wide: ctrl+I makes it italic", (await value()).startsWith("make _this_ bold"), await value());
  await W.p.keyboard.press("Control+i"); await W.wait(300);
  check("wide: and again takes it away", (await value()).startsWith("make this bold"), await value());

  const wideSecond = (await value()).indexOf("second line");
  await wideSelect(wideSecond, wideSecond);
  await W.p.keyboard.press("Control+Shift+Digit8"); await W.wait(300);
  check("wide: ctrl+shift+8 makes a bulleted list", (await value()).endsWith("\n- second line"), await value());

  await wideSelect(10, 14);
  await W.p.keyboard.type("`"); await W.wait(300);
  check("wide: ` puts the selection in code", (await value()).startsWith("make this `bold`") && (await wideSelected()) === "bold", await value());
  await wideSelect(14, 14);
  await W.p.keyboard.type("`"); await W.wait(300);
  check("wide: without a selection ` is typed", (await value()).startsWith("make this `bol`d`"), await value());
  await W.p.keyboard.press("Control+z"); await W.wait(300);

  // A paste with formatting, at the end
  const end = (await value()).length;
  await wideSelect(end, end);
  await wideTextarea.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/html", "<h2>Pasted</h2><p>with <strong>bold</strong> and <code>code</code></p><blockquote><p>a quote</p></blockquote>");
    data.setData("text/plain", "Pasted\nwith bold and code\na quote");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await W.wait(300);
  check("wide: formatted text is pasted as Markdown", (await value()).endsWith("\n- second line## Pasted\n\nwith **bold** and `code`\n\n> a quote"), JSON.stringify(await value()));

  await W.back(); await W.settle(6000);
  const wideSaved = await api.noteContent("My Notes", shortcuts);
  check("wide: it's all saved", wideSaved === "make this `bold`\n- second line## Pasted\n\nwith **bold** and `code`\n\n> a quote", JSON.stringify(wideSaved));
  await W.ctx.close();
  await b.close();
});
