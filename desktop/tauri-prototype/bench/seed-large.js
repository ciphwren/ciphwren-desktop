// PROTOTYPE, throwaway: fills the account `ram-bench-large` on the local test server with a heavy
// user's data (1,500 notes, 2,000 events, 500 tasks, 1,000 contacts, 1,000 bookmarks), for the RAM
// comparison. Run once: node seed-large.js (from this folder; uses e2e/lib.js).
process.env.E2E_USER ||= "ram-bench-large";
process.env.E2E_PASSWORD ||= "ram-bench-password";
const { config, Etebase } = require("../../../e2e/lib");

const pad = (x) => String(x).padStart(2, "0");
const stamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
const words = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua".split(" ");
const text = (i, n) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 3) % words.length]).join(" ");
const calendar = (lines) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ciphwren-desktop ram bench", ...lines, "END:VCALENDAR", ""].join("\r\n");

async function collection(etebase, type, name, count, make) {
  const colMgr = etebase.getCollectionManager();
  const col = await colMgr.create(type, { name, mtime: Date.now() }, "");
  await colMgr.upload(col);
  const itemMgr = colMgr.getItemManager(col);
  for (let start = 0; start < count; start += 100) {
    const batch = [];
    for (let i = start; i < Math.min(count, start + 100); i++) {
      const [meta, content] = make(i);
      batch.push(await itemMgr.create({ mtime: Date.now(), ...meta }, content));
    }
    await itemMgr.batch(batch);
  }
  console.log(`${name}: ${count}`);
}

(async () => {
  const etebase = await Etebase.Account.signup({ username: config.username, email: `${config.username}@example.invalid` }, config.password, config.serverUrl);
  const now = Date.now();
  for (const notebook of ["Personal", "Work", "Archive"]) {
    await collection(etebase, "etebase.md.note", notebook, 500, (i) => [{ name: `${notebook} note ${i}` },
      `# ${notebook} note ${i}\n\n${Array.from({ length: 1 + (i % 8) }, (_, p) => text(i + p, 60)).join("\n\n")}\n\n- [ ] ${text(i, 5)}\n- [x] ${text(i + 1, 5)}`]);
  }
  await collection(etebase, "etebase.vevent", "Calendar", 2000, (i) => {
    const start = new Date(now + (i - 1000) * 9 * 3600000);
    const uid = `large-event-${i}`;
    return [{ name: uid }, calendar(["BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp(start)}`, `SUMMARY:Event ${i} ${text(i, 3)}`,
      `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + 3600000))}`, `DESCRIPTION:${text(i, 25)}`,
      ...((i % 50 === 0) ? ["RRULE:FREQ=WEEKLY;COUNT=52"] : []), "END:VEVENT"])];
  });
  await collection(etebase, "etebase.vtodo", "Tasks", 500, (i) => {
    const due = new Date(now + (i - 250) * 86400000);
    const uid = `large-task-${i}`;
    return [{ name: uid }, calendar(["BEGIN:VTODO", `UID:${uid}`, `DTSTAMP:${stamp(due)}`, `SUMMARY:Task ${i} ${text(i, 4)}`,
      `DUE:${stamp(due)}`, `PRIORITY:${[1, 5, 9][i % 3]}`, ...((i % 3 === 0) ? ["STATUS:COMPLETED", `COMPLETED:${stamp(due)}`] : []), "END:VTODO"])];
  });
  await collection(etebase, "etebase.vcard", "Contacts", 1000, (i) => {
    const uid = `large-contact-${i}`;
    return [{ name: uid }, ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, `FN:Person ${i} ${words[i % words.length]}`,
      `N:${words[i % words.length]};Person ${i};;;`, `TEL;TYPE=cell:+30 69${String(10000000 + i * 37).slice(0, 8)}`,
      `EMAIL:person${i}@example.com`, `NOTE:${text(i, 12)}`, "END:VCARD", ""].join("\r\n")];
  });
  await collection(etebase, "etebase.bookmark", "Bookmarks", 1000, (i) => {
    const url = `https://example.com/page/${i}`;
    return [{ name: `Page ${i} ${text(i, 4)}`, url, description: text(i, 15), tags: [words[i % 5], words[i % 7]], created: now - i * 3600000, savedFrom: "computer" }, url];
  });
  await etebase.logout();
  console.log(`Seeded ${config.username} on ${config.serverUrl}`);
})().catch((e) => { console.log("FAILED", e); process.exit(1); });
