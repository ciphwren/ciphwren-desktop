// The history of notes, events, tasks, contacts and bookmarks: their versions on the server (made here
// by saving them on the server a few times), what changed since the one before, bringing back an
// earlier one (checked on the server: it's the item's content and title again, as a new version), and
// what's shown offline. Which lines of a version count as added and removed is checked without a
// browser: test/historyDiff.test.js.
// It uses an account of its own (made for each run).
const { launch, session, run, check, Etebase, unique, newAccount, waitFor, collectionOf, sleep } = require("../lib");

const types = { notes: "etebase.md.note", calendar: "etebase.vevent", tasks: "etebase.vtodo", contacts: "etebase.vcard", bookmarks: "etebase.bookmark" };

// Saves an item on the server once for each of its versions (each is a revision), a second apart. A
// version can have more meta than its name (a bookmark is all in its meta).
async function addVersions(etebase, col, versions) {
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  const item = await itemMgr.create({ name: versions[0].name, mtime: Date.now(), ...versions[0].meta }, versions[0].content);
  await itemMgr.batch([item]);
  for (const v of versions.slice(1)) {
    await sleep(1100);
    item.setMeta({ ...item.getMeta(), name: v.name, mtime: Date.now(), ...v.meta });
    await item.setContent(v.content);
    await itemMgr.batch([item]);
  }
  return item.uid;
}

// The item as the server has it now, and how many versions it has
async function serverItem(etebase, col, uid) {
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  const item = await itemMgr.fetch(uid);
  const revisions = await itemMgr.itemRevisions(item, { limit: 50 });
  return { name: item.getMeta().name, meta: item.getMeta(), content: await item.getContent(Etebase.OutputFormat.String), versions: revisions.data.length };
}

let last;
const waitForItem = (etebase, col, uid, fn) => waitFor(async () => fn(last = await serverItem(etebase, col, uid)));

const pad = (x) => String(x).padStart(2, "0");
const icalDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const ics = (uid, title, location) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//e2e", "BEGIN:VEVENT", `UID:${uid}`,
  `DTSTART:${icalDate(new Date())}T110000`, `DTEND:${icalDate(new Date())}T120000`, `SUMMARY:${title}`, `LOCATION:${location}`,
  "END:VEVENT", "END:VCALENDAR", "",
].join("\r\n");
const vtodo = (uid, title, lines) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//e2e", "BEGIN:VTODO", `UID:${uid}`, `SUMMARY:${title}`, ...lines, "END:VTODO", "END:VCALENDAR", "",
].join("\r\n");
const vcard = (uid, name, lines) => ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, `FN:${name}`, ...lines, "END:VCARD", ""].join("\r\n");

// The bookmark list of the account (made here, as the first run doesn't make one)
async function bookmarkList(etebase) {
  const colMgr = etebase.getCollectionManager();
  const found = (await colMgr.list([types.bookmarks], { limit: 50 })).data.find((x) => !x.isDeleted);
  if (found) {
    return found;
  }
  const col = await colMgr.create(types.bookmarks, { name: "Bookmarks", mtime: Date.now() }, "");
  await colMgr.upload(col);
  return col;
}

run(async () => {
  const n = unique();
  const { username, password, etebase } = await newAccount("desktop-hist");

  const b = await launch();
  const A = await session(b, "A", { width: 1440, height: 900 });
  const { p, vis, btn, wait, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const versionRow = (i) => p.getByRole("button", { name: /^Version of / }).locator("visible=true").nth(i);
  // (whitespace as one space: the labels for screen readers are blocks of their own in the text)
  const shown = async () => (await vis('[data-testid="history-version"]').innerText()).replace(/\s+/g, " ");

  await A.login({ username, password });
  await A.finish();

  // A note saved three times: the second added a line and changed one, the third changed the title
  const notes = await collectionOf(etebase, types.notes);
  const first = { name: `Plan ${n}`, content: "Kickoff with design and eng.\n\n- Ship offline mode" };
  const second = { name: `Plan ${n}`, content: "Kickoff with design, eng and support.\n\n- Ship offline mode\n- Cut response times" };
  const third = { name: `Q4 plan ${n}`, content: second.content };
  const noteUid = await addVersions(etebase, notes, [first, second, third]);
  const single = await addVersions(etebase, notes, [{ name: `Ideas ${n}`, content: "Only one version" }]);
  check("the server has the versions", (await serverItem(etebase, notes, noteUid)).versions === 3 &&
    (await serverItem(etebase, notes, single)).versions === 1);

  await btn(/^sync$/i).click(); await settle(5000);
  await A.open(`Q4 plan ${n}`);
  await btn(/^history$/i).click(); await settle(4000);
  check("the history lists the versions, newest first, the first as the current one", (await p.getByRole("button", { name: /^Version of / }).locator("visible=true").count() === 3) &&
    (await versionRow(0).getAttribute("aria-label")).endsWith("Current") && (await versionRow(2).getAttribute("aria-label")).endsWith("Earlier version"), await A.text());
  check("the current version shows its title change", (await shown()).includes(`Q4 plan ${n}`) && (await shown()).includes(`was Plan ${n}`) &&
    (await shown()).includes("This is the current version"), await shown());
  await versionRow(1).click(); await settle(800);
  const second_ = await shown();
  check("an earlier version shows the lines added and removed since the one before it", second_.includes("Added: • Cut response times") &&
    second_.includes("Removed: Kickoff with design and eng.") && second_.includes("+ 2 added") && second_.includes("− 1 removed"), second_);
  await versionRow(2).click(); await settle(800);
  check("the first version has nothing to compare with", (await shown()).includes("First version") && !(await shown()).includes("Added:"), await shown());

  // Bringing back the first version: a new version, with the first one's title and content
  await btn(/^restore this version$/i).click(); await settle(800);
  const dialog = p.locator('[data-testid="restore-dialog"] >> visible=true');
  check("restoring asks first", (await dialog.count() === 1) && (await dialog.innerText()).includes("saved as a new version"));
  await dialog.getByRole("button", { name: "Restore", exact: true }).click(); await settle(3000);
  check("the restored version is the note's content and title on the server, as a fourth version", await waitForItem(etebase, notes, noteUid, (x) =>
    (x.name === first.name) && (x.content === first.content) && (x.versions === 4)), JSON.stringify(last));
  check("and the note shows it", await A.has("Kickoff with design and eng.") && !(await A.has("Cut response times")), await A.text());

  // A note with only one version
  await A.open(`Ideas ${n}`);
  await btn(/^history$/i).click(); await settle(4000);
  check("a note with one version says so", (await shown()).includes("This is the only version so far"), await shown());
  await btn(/^back$/i).click(); await settle(1500);

  // An event whose place changed
  const calendar = await collectionOf(etebase, types.calendar);
  const eventUid = `lunch-${n}`;
  const eventItem = await addVersions(etebase, calendar, [
    { name: eventUid, content: ics(eventUid, `Lunch ${n}`, "Room 2") },
    { name: eventUid, content: ics(eventUid, `Lunch ${n}`, "Main room") },
  ]);
  await sideRow("Calendar").click(); await settle(3000);
  await btn(/^sync$/i).click(); await settle(5000);
  await btn(/^week view$/i).click(); await settle(1500);
  await p.locator('[data-testid="time-grid"] >> visible=true').getByRole("button", { name: `Event Lunch ${n}`, exact: true }).click(); await settle(800);
  await p.locator('[data-testid="event-details"] >> visible=true').getByRole("button", { name: "History" }).click(); await settle(4000);
  const event = await shown();
  check("the history of an event shows the field that changed, and what it was", event.includes("Location") && event.includes("Changed") &&
    event.includes("Main room") && event.includes("was Room 2") && event.includes("± 1 changed"), event);
  await versionRow(1).click(); await settle(800);
  await btn(/^restore this version$/i).click(); await settle(800);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click(); await settle(3000);
  check("restoring an event puts its earlier content back on the server", await waitForItem(etebase, calendar, eventItem, (x) =>
    x.content.includes("LOCATION:Room 2") && (x.versions === 3)), JSON.stringify(last));

  // Offline, the history can't be loaded, which it says; once online again it can
  await p.locator('[data-testid="time-grid"] >> visible=true').getByRole("button", { name: `Event Lunch ${n}`, exact: true }).click(); await settle(800);
  await A.ctx.setOffline(true); await wait(500);
  await p.locator('[data-testid="event-details"] >> visible=true').getByRole("button", { name: "History" }).click(); await settle(3000);
  const problem = vis('[data-testid="history-problem"]');
  check("offline, it says that the history needs a connection", (await problem.count() === 1) && (await problem.innerText()).includes("History needs a connection"),
    await A.text());
  await A.ctx.setOffline(false); await wait(1000);
  await btn(/^try again$/i).click(); await settle(4000);
  check("and loads it when asked to again, online", await p.getByRole("button", { name: /^Version of / }).locator("visible=true").count() === 3, await A.text());

  // A task that got a priority and a tag, from its details
  const tasks = await collectionOf(etebase, types.tasks);
  const taskUid = `invoice-${n}`;
  const taskItem = await addVersions(etebase, tasks, [
    { name: taskUid, content: vtodo(taskUid, `Invoice ${n}`, []) },
    { name: taskUid, content: vtodo(taskUid, `Invoice ${n}`, ["PRIORITY:1", "CATEGORIES:money"]) },
  ]);
  await sideRow("Tasks").click(); await settle(3000);
  await btn(/^sync$/i).click(); await settle(5000);
  await p.getByRole("button", { name: `Task Invoice ${n}` }).click(); await settle(1500);
  await p.locator('[data-testid="task-details"] >> visible=true').getByRole("button", { name: "History" }).click(); await settle(4000);
  const task = await shown();
  check("the history of a task shows the fields added", task.includes("Priority") && task.includes("High") && task.includes("Tags") && task.includes("+ money") &&
    task.includes("+ 2 added") && task.includes("Status") && task.includes("Not done"), task);
  await versionRow(1).click(); await settle(800);
  await btn(/^restore this version$/i).click(); await settle(800);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click(); await settle(3000);
  check("restoring a task puts its earlier content back on the server", await waitForItem(etebase, tasks, taskItem, (x) =>
    !x.content.includes("PRIORITY:1") && !x.content.includes("CATEGORIES") && (x.versions === 3)), JSON.stringify(last));

  // A contact whose email changed, from the button next to "Edit contact"
  const contacts = await collectionOf(etebase, types.contacts);
  const contactUid = `maya-${n}`;
  await addVersions(etebase, contacts, [
    { name: contactUid, content: vcard(contactUid, `Maya ${n} Kowalski`, ["EMAIL:maya@studio-k.example", "ORG:Studio K"]) },
    { name: contactUid, content: vcard(contactUid, `Maya ${n} Kowalski`, ["EMAIL:maya@work.example", "ORG:Studio K", "TEL;TYPE=cell:+49 30 5550 1377"]) },
  ]);
  await sideRow("Contacts").click(); await settle(3000);
  await btn(/^sync$/i).click(); await settle(5000);
  await p.getByRole("button", { name: `Contact Maya ${n} Kowalski` }).click(); await settle(2000);
  await btn(/^history$/i).click(); await settle(4000);
  const contact = await shown();
  check("the history of a contact shows the email that changed and the phone added", contact.includes("Email") && contact.includes("+ maya@work.example") &&
    contact.includes("− maya@studio-k.example") && contact.includes("+ +49 30 5550 1377 · cell") && contact.includes("Organisation"), contact);
  check("under its name and address book", (await A.text()).replace(/\s+/g, " ").includes(`Maya ${n} Kowalski History`) && (await A.text()).includes("Contacts ›"), await A.text());

  // A bookmark whose title and note changed: it's all in its meta, which restoring brings back
  const bookmarks = await bookmarkList(etebase);
  const url = `https://example.com/article-${n}`;
  const bookmarkItem = await addVersions(etebase, bookmarks, [
    { name: `Article ${n}`, content: url, meta: { url, created: Date.now(), tags: ["read"] } },
    { name: `Good article ${n}`, content: url, meta: { url, description: "For the weekend", tags: ["read"] } },
  ]);
  await sideRow("Bookmarks").click(); await settle(3000);
  await btn(/^sync$/i).click(); await settle(5000);
  await p.locator('[data-testid="bookmark-list"] >> visible=true').getByRole("button", { name: `Bookmark Good article ${n}` }).click(); await settle(800);
  await p.locator('[data-testid="bookmark-panel"] >> visible=true').getByRole("button", { name: "History" }).click(); await settle(4000);
  const bookmark = await shown();
  check("the history of a bookmark shows its title that changed and the note added", bookmark.includes(`Good article ${n}`) && bookmark.includes(`was Article ${n}`) &&
    bookmark.includes("For the weekend") && bookmark.includes("Added"), bookmark);
  await versionRow(1).click(); await settle(800);
  await btn(/^restore this version$/i).click(); await settle(800);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click(); await settle(3000);
  check("restoring a bookmark brings back its title and note, and keeps its link and tags", await waitForItem(etebase, bookmarks, bookmarkItem, (x) =>
    (x.name === `Article ${n}`) && !x.meta.description && (x.meta.url === url) && (x.meta.tags?.[0] === "read") && (x.versions === 3)), JSON.stringify(last));

  await b.close();
});
