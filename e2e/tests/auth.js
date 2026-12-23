// The screens of logging in and signing up: a bar with help links and a card on wide screens, the
// menu on phones; the server can be changed; signing up needs agreeing that the password can't be
// recovered, and makes the account on the server. Which server URLs are refused is checked without a
// browser: test/serverUrl.test.js; here only that the message is shown.
const { launch, session, run, check, config, Etebase, unique } = require("../lib");

run(async () => {
  const n = unique();
  const b = await launch();

  // Wide screens
  const A = await session(b, "A", { width: 1440, height: 900 });
  const { p, vis, btn, wait, settle } = A;
  // (the whole page: these screens have no drawer, which A.has leaves out)
  const has = async (text) => (await p.innerText("body")).includes(text);
  await p.goto(config.appUrl + "/"); await settle(4000);
  check("the login has its own bar with the help links, and no menu", (await p.getByRole("link", { name: "Source code" }).count() === 1) &&
    (await p.getByRole("link", { name: "Report an issue" }).count() === 1) && (await btn(/^main menu$/i).count() === 0));
  check("the login shows the app's name, Ciphwren Desktop", await has("Ciphwren Desktop") && !(await has("EteSync")), (await p.innerText("body")).slice(0, 200));
  const html = await (await fetch(config.appUrl + "/")).text();
  check("and so does the page's title, before a screen sets its own", html.includes("<title>Ciphwren Desktop</title>"), html.match(/<title>.*?<\/title>/)?.[0]);
  check("and links the website and its help", (await p.getByRole("link", { name: "Website" }).count() === 1) && (await p.getByRole("link", { name: "Help" }).count() === 1));
  check("it uses Ciphwren's server unless another is set", await has("Ciphwren (ciphwren.com)") && await vis('input[aria-label="Server URL"]').count() === 0);
  await btn(/^log in$/i).click(); await settle(800);
  check("empty fields are required, not the server", ((await p.innerText("body")).match(/This field is required/g) ?? []).length === 2);
  await vis('[aria-label="Advanced settings"]').click(); await wait(300);
  check("Advanced settings opens the server's field", await vis('input[aria-label="Server URL"]').count() === 1);
  await vis('input[aria-label="Server URL"]').fill("http://example.com");
  await vis('input[aria-label="Username"]').fill("someone");
  await vis('input[aria-label="Password"]').fill("something");
  await btn(/^log in$/i).click(); await settle(800);
  check("a server without https is refused", await has("Has to start with https"));
  await btn(/^show password$/i).click(); await wait(300);
  // (shown, it has no type, which is text)
  check("the password can be shown", ((await vis('input[aria-label="Password"]').getAttribute("type")) ?? "text") === "text");

  // Signing up
  await p.getByRole("link", { name: "Create an account" }).click(); await settle(2000);
  check("the signup is reached from the login", await has("Create an account") && await has("Already have one?"));
  const username = `auth-${n}`;
  const password = `auth-password-${n}`;
  check("with Ciphwren's server, signing up is on its website", await btn(/^sign up on ciphwren\.com$/i).count() === 1 && await vis('input[aria-label="Email"]').count() === 0);
  await vis('[aria-label="Advanced settings"]').click(); await wait(300);
  await vis('input[aria-label="Server URL"]').fill(config.serverUrl);
  await vis('input[aria-label="Username"]').fill(username);
  await vis('input[aria-label="Email"]').fill(`${username}@example.invalid`);
  await vis('input[aria-label="Password"]').fill("short");
  check("a short password is shown as too short", await has("Too short"));
  await vis('input[aria-label="Password"]').fill(password);
  check("a long one as strong", await has("Strong"));
  const create = btn(/^create account$/i);
  check("signing up needs agreeing that the password can't be recovered", (await create.getAttribute("aria-disabled")) === "true");
  await create.click({ force: true }); await settle(1500);
  let made = true;
  try {
    await (await Etebase.Account.login(username, password, config.serverUrl)).logout();
  } catch {
    made = false;
  }
  check("and nothing is made without it", !made);
  await p.getByRole("checkbox", { name: "I understand my password can't be recovered" }).click(); await wait(300);
  await create.click(); await settle(10000);
  check("then the account is made, and set up", await has("Set Up Your Account"), (await p.innerText("body")).slice(0, 300));
  let loggedIn;
  try {
    await (await Etebase.Account.login(username, password, config.serverUrl)).logout();
    loggedIn = true;
  } catch {
    loggedIn = false;
  }
  check("the account is on the server", loggedIn);
  await A.ctx.close();

  // Phones: the menu has logging in and signing up
  const B = await session(b, "B", { width: 400, height: 820 });
  await B.p.goto(config.appUrl + "/"); await B.settle(4000);
  await B.btn(/^main menu$/i).click(); await B.settle(1000);
  check("on a phone, the menu says it's not logged in", await B.p.getByText("Not logged in").count() === 1);
  await B.btn(/^create account$/i).click(); await B.settle(2000);
  check("and opens the signup", (await B.p.innerText("body")).includes("Already have one?"));
  await B.btn(/^main menu$/i).click(); await B.settle(1000);
  await B.btn(/^log in$/i).first().click(); await B.settle(2000);
  check("and the login", (await B.p.innerText("body")).includes("New here?"));
  await b.close();
});
