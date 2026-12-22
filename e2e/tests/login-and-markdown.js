// The server URL has to be https unless it's on the local network, and notes are rendered as markdown
const { launch, session, run, check, api, unique, config } = require("../lib");
run(async () => {
  const name = "Markdown " + unique();
  await api.addNote("My Notes", name, "# Heading\n\nSome **bold** text.\n\n- [ ] a task\n- [x] done task");
  const b = await launch();
  const A = await session(b, "A");
  await A.p.goto(config.appUrl + "/"); await A.settle(4000);
  await A.vis('[aria-label="Advanced settings"]').click(); await A.wait(500);
  await A.vis('input[aria-label="Username"]').fill(config.username);
  await A.vis('input[aria-label="Password"]').fill(config.password);
  for (const [url, expected] of [["http://example.com", "Has to start with https"], ["example.com", "Must be a URL"], ["http://127.0.0.1.evil.com", "Has to start with https"]]) {
    await A.vis('input[aria-label="Server URL"]').fill(url);
    await A.btn(/^log in$/i).click(); await A.settle(1200);
    const t = await A.p.innerText("body");
    check(`${url} is refused`, t.includes(expected) && t.includes("New here?"));
  }
  await A.vis('input[aria-label="Server URL"]').fill(config.serverUrl);
  await A.btn(/^log in$/i).click();
  // (logging in derives the key from the password, which takes much longer on a slow machine)
  await A.p.waitForURL((u) => u.pathname !== "/login", { timeout: 30000 }).catch(() => {}); await A.settle(8000);
  check("the test server is accepted, and the app opens on the calendar", new URL(A.p.url()).pathname === "/calendar", A.p.url());
  await A.p.goto(config.appUrl + "/notes"); await A.settle(4000);
  check("its notes are there", await A.has(name));
  // The menu says which server the account is on (with http://, as the test server isn't encrypted)
  await A.btn(/^main menu$/i).click(); await A.settle(1000);
  const server = await A.p.locator('[aria-label^="Server: "] >> visible=true').first().getAttribute("aria-label").catch(() => "");
  check("the menu shows the server", server === `Server: ${config.serverUrl.replace(/\/+$/, "")}` &&
    await A.p.getByText(config.serverUrl.replace(/\/+$/, ""), { exact: true }).locator("visible=true").count() === 1, server);
  await A.p.keyboard.press("Escape"); await A.p.mouse.click(1000, 400); await A.settle(800);
  await A.open(name); await A.settle(1500);
  const shown = await A.viewerText();
  check("the heading is rendered", /^Heading$/m.test(shown), shown);
  check("bold is rendered, without the asterisks", shown.includes("Some bold text.") && !shown.includes("**"));
  check("the tasks are checkboxes", (await A.p.locator('[data-testid="note-viewer"] [role=checkbox] >> visible=true').count()) === 2);
  await b.close();
});
