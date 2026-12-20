// The contact editor: it shows every phone number, email and address of a contact, each with its
// type; what's added, changed and removed in it is what the server gets, and the properties it
// doesn't show (an IMPP, X- fields, an Android label) stay as they were. A new contact made with
// several numbers still has them all after reloading. It uses an account of its own.
const { launch, session, run, check, Etebase, unique, newAccount, collectionOf, waitFor } = require("../lib");

// The content of the contact with this UID on the server, unfolded, or undefined
async function serverContact(etebase, col, uid) {
  const items = await etebase.getCollectionManager().getItemManager(col).list({ limit: 200 });
  for (const item of items.data) {
    const content = (item.isDeleted) ? "" : await item.getContent(Etebase.OutputFormat.String);
    if (content.includes(`UID:${uid}\r\n`)) {
      return content.replace(/\r\n[ \t]/g, "");
    }
  }
  return undefined;
}

// The lines of a vCard with the property, e.g. every TEL (with a group too, "ITEM1.TEL")
const linesOf = (content, name) => (content ?? "").split("\r\n").filter((x) => new RegExp(`^([\\w-]+\\.)?${name}[;:]`, "i").test(x));
const sameLines = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

run(async () => {
  const n = unique();
  const { etebase, ...account } = await newAccount("contact-edit");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, vis, btn, wait, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const value = (label) => vis(`input[aria-label="${label}"]`).inputValue();
  // The type a row shows (its picker's label is e.g. "Phone 2 type: Work")
  const picker = (label) => p.getByRole("button", { name: new RegExp(`^${label} type: `) }).locator("visible=true");
  const typeOf = async (label) => (await picker(label).count() === 1) ? (await picker(label).getAttribute("aria-label")).slice(`${label} type: `.length) : undefined;
  const setType = async (label, type) => {
    await picker(label).click(); await wait(500);
    await p.getByRole("menuitem", { name: type, exact: true }).click(); await wait(400);
  };
  const openEditor = async (name) => {
    await sideRow("Contacts").click(); await settle(2500);
    await p.getByRole("button", { name: `Contact ${name}` }).first().click(); await settle(1500);
    await btn(/^edit contact$/i).click(); await settle(2000);
  };

  await A.login(account);
  await A.finish();
  const col = await collectionOf(etebase, "etebase.vcard");

  // A contact from another app, with two phones (one in a group with an Android label), another
  // phone, two emails, an address, and properties the editor doesn't show
  const uid = `maya-${n}`;
  const name = `Maya ${n} Kowalski`;
  const kept = ["ITEM1.X-ABLABEL:Studio", "IMPP:xmpp:maya@chat.example", "X-SPOUSE;X-SOURCE=phone:Jan", "NICKNAME:Mayka", "BDAY:19900412"];
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  await itemMgr.batch([await itemMgr.create({ name: uid, mtime: Date.now() }, [
    "BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, `FN:${name}`, `N:Kowalski;Maya ${n};;;`,
    "TEL;TYPE=cell:+49 30 5550 1377", "TEL;TYPE=work,voice;PREF=1:+49 30 5550 1300", "ITEM1.TEL;TYPE=cell:+49 30 5550 1388",
    "EMAIL;TYPE=home:maya@home.example", "EMAIL;TYPE=work:maya@studio-k.example",
    "ADR;TYPE=work:;;Torstraße 1;Berlin;;10119;Germany",
    ...kept, "END:VCARD", "",
  ].join("\r\n"))]);
  await A.sync();

  await openEditor(name);
  check("the editor shows every phone, with its type",
    (await value("Phone")) === "+49 30 5550 1377" && (await typeOf("Phone")) === "Mobile" &&
    (await value("Phone 2")) === "+49 30 5550 1300" && (await typeOf("Phone 2")) === "Work" &&
    (await value("Phone 3")) === "+49 30 5550 1388" && (await typeOf("Phone 3")) === "Mobile",
    [await value("Phone"), await typeOf("Phone"), await value("Phone 2"), await typeOf("Phone 2"), await value("Phone 3"), await typeOf("Phone 3")]);
  check("every email, with its type",
    (await value("Email")) === "maya@home.example" && (await typeOf("Email")) === "Home" &&
    (await value("Email 2")) === "maya@studio-k.example" && (await typeOf("Email 2")) === "Work");
  check("and the address, with its type",
    (await value("Address street")) === "Torstraße 1" && (await value("Address city")) === "Berlin" &&
    (await value("Address postal code")) === "10119" && (await value("Address country")) === "Germany" && (await typeOf("Address")) === "Work",
    await A.text());

  // Changing a number, a type and the city, removing an email, adding a phone
  await vis('input[aria-label="Phone 2"]').fill("+49 30 5550 1311");
  await setType("Email", "Work");
  await btn(/^remove email 2$/i).click(); await wait(300);
  await btn(/^add phone$/i).click(); await wait(300);
  await vis('input[aria-label="Phone 4"]').fill("+30 210 555 0100");
  await setType("Phone 4", "Home");
  await vis('input[aria-label="Address city"]').fill("Potsdam");
  await btn(/^save$/i).click(); await settle(2500);

  let saved;
  const expected = {
    TEL: ["TEL;TYPE=cell:+49 30 5550 1377", "TEL;TYPE=work,voice;PREF=1:+49 30 5550 1311", "ITEM1.TEL;TYPE=cell:+49 30 5550 1388", "TEL;TYPE=home:+30 210 555 0100"],
    EMAIL: ["EMAIL;TYPE=work:maya@home.example"],
    ADR: ["ADR;TYPE=work:;;Torstraße 1;Potsdam;;10119;Germany"],
  };
  const matches = () => Object.entries(expected).every(([prop, want]) => sameLines(linesOf(saved, prop), want));
  check("the server has exactly the phones, emails and address shown, with their types", await waitFor(async () => {
    saved = await serverContact(etebase, col, uid);
    return matches();
  }), saved);
  check("and the properties the editor doesn't show are as they were", kept.every((x) => saved.split("\r\n").includes(x)), saved);

  // Opened again, it shows what was saved
  await openEditor(name);
  check("opened again, the editor shows what was saved",
    (await value("Phone 2")) === "+49 30 5550 1311" && (await value("Phone 4")) === "+30 210 555 0100" && (await typeOf("Phone 4")) === "Home" &&
    (await value("Email")) === "maya@home.example" && (await typeOf("Email")) === "Work" &&
    (await p.locator('input[aria-label="Email 2"]').count()) === 0 && (await value("Address city")) === "Potsdam");
  // Removing the address and a phone
  await btn(/^remove address$/i).click(); await wait(300);
  await btn(/^remove phone 3$/i).click(); await wait(300);
  await btn(/^save$/i).click(); await settle(2500);
  expected.TEL = expected.TEL.filter((x) => !x.startsWith("ITEM1.TEL"));
  expected.ADR = [];
  check("removing the address and a phone removes them on the server", await waitFor(async () => {
    saved = await serverContact(etebase, col, uid);
    return matches();
  }), saved);
  check("the other properties are still as they were", kept.every((x) => saved.split("\r\n").includes(x)), saved);

  // A new contact with several numbers
  const grace = `Grace ${n} Hopper`;
  await sideRow("Contacts").click(); await settle(2000);
  await btn(/^new contact$/i).click(); await settle(2000);
  await vis('input[aria-label="Name"]').fill(grace);
  await vis('input[aria-label="Phone"]').fill("+1 555 0100");
  await btn(/^add phone$/i).click(); await wait(300);
  await vis('input[aria-label="Phone 2"]').fill("+1 555 0101");
  await setType("Phone 2", "Work");
  await btn(/^add phone$/i).click(); await wait(300);
  await vis('input[aria-label="Phone 3"]').fill("+1 555 0102");
  await setType("Phone 3", "Home fax");
  await btn(/^save$/i).click(); await settle(2500);
  let graceSaved;
  check("a new contact's numbers are all on the server, with their types", await waitFor(async () => {
    const items = await itemMgr.list({ limit: 200 });
    graceSaved = "";
    for (const item of items.data) {
      const content = await item.getContent(Etebase.OutputFormat.String);
      if (content.includes(`FN:${grace}`)) {
        graceSaved = content;
      }
    }
    return sameLines(linesOf(graceSaved, "TEL"), ["TEL;TYPE=cell:+1 555 0100", "TEL;TYPE=work:+1 555 0101", "TEL;TYPE=fax,home:+1 555 0102"]);
  }), graceSaved);

  await p.reload(); await settle(6000);
  await openEditor(grace);
  check("after reloading, the editor still shows all of its numbers",
    (await value("Phone")) === "+1 555 0100" && (await value("Phone 2")) === "+1 555 0101" && (await value("Phone 3")) === "+1 555 0102" &&
    (await typeOf("Phone 3")) === "Home fax", await A.text());

  await b.close();
  await etebase.logout();
});
