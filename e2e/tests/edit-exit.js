// Wide screens: editing ends with escape, or with a click around the note (not in it). Deleting the
// note from the editor can be undone. And the message after moving a note to another notebook can be
// read, over the columns, in the light and the dark scheme (only that is checked in both: the rest
// doesn't depend on the scheme).
const { launch, session, run, check, api, unique } = require("../lib");
run(async () => {
  const n = unique();
  const name = "Aa exit " + n, other = "Exit other " + n;
  await api.addNote("My Notes", name, "a note to edit");
  await api.addNote(other, "Placeholder " + n, "so that the notebook is there");
  const b = await launch();
  // The message's colours depend on the scheme, so it's read in both; the rest is the same code in
  // either (view-mode.js checks the dark theme itself)
  const moveMessage = async (A, scheme, to) => {
    await A.chooseNotebook(to); await A.wait(300);
    const message = await A.p.evaluate(() => {
      const el = [...document.querySelectorAll("div")].find((d) => d.childElementCount === 0 && (d.textContent || "").startsWith("Moved to"));
      if (!el) {
        return null;
      }
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + 5, r.y + r.height / 2);
      // Its color and the background behind it
      let bg = "rgba(0, 0, 0, 0)";
      for (let e = el; e && /rgba\(0, 0, 0, 0\)/.test(bg); e = e.parentElement) {
        bg = getComputedStyle(e).backgroundColor;
      }
      return { text: el.textContent, onTop: el === top || el.contains(top), color: getComputedStyle(el).color, bg };
    });
    check(`${scheme}: moving the note shows a message`, !!message && message.text.startsWith("Moved to"), message);
    check(`${scheme}: which isn't covered by the columns`, !!message && message.onTop, message);
    check(`${scheme}: and can be read`, !!message && message.color !== message.bg, message);
  };
  const edit = async (A) => { await A.p.locator('[data-testid="note-viewer"] >> text=a note to edit').first().click(); await A.settle(1200); };

  const A = await session(b, "light", { width: 1280, height: 800 });
  await A.p.emulateMedia({ colorScheme: "light" });
  await A.login();
  const inEditor = async () => (await A.p.locator('textarea[aria-label="Content"] >> visible=true').count()) > 0;

  await A.open(name);
  await edit(A);
  check("clicking the note edits it", await inEditor());
  await A.p.keyboard.press("Escape"); await A.wait(1000);
  check("escape ends editing", !(await inEditor()) && (await A.viewerText()).includes("a note to edit"));

  // Deleting from the editor doesn't ask: the note leaves, and Undo brings it back, never deleted
  await edit(A);
  await A.btn(/^delete$/i).click(); await A.settle(1500);
  check("delete in the editor shows \"Note deleted\" with Undo", await A.p.getByText("Note deleted").locator("visible=true").count() === 1);
  await A.btn(/^undo$/i).click(); await A.wait(9000);
  check("undo keeps the note, also on the server", (await api.noteNames()).includes(name));
  await A.open(name);

  await edit(A);
  await A.p.locator('textarea[aria-label="Content"] >> visible=true').click(); await A.settle(800);
  check("a click in the note keeps editing", await inEditor());
  // Around the sheet: just left of it
  const sheet = await A.p.locator('textarea[aria-label="Content"] >> visible=true').boundingBox();
  await A.p.mouse.click(sheet.x - 45, sheet.y + 100); await A.settle(1000);
  check("a click around the note ends editing", !(await inEditor()));

  // Moving it to another notebook says so, readably
  await edit(A);
  await moveMessage(A, "light", other);
  await A.ctx.close();

  // In dark mode, moving it back
  const D = await session(b, "dark", { width: 1280, height: 800 });
  await D.p.emulateMedia({ colorScheme: "dark" });
  await D.login();
  await D.open(name);
  await edit(D);
  await moveMessage(D, "dark", "My Notes");
  await D.ctx.close();
  await b.close();
});
