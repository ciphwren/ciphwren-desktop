// Helpers of the sync tests: an account on the Etebase test server (E2E_SERVER, the one the browser
// tests use), a network that can be cut (a proxy between the devices and the server), and devices.
require("../register");
const Etebase = require("etebase");
const net = require("net");
const path = require("path");
const { fork } = require("child_process");

const serverUrl = process.env.E2E_SERVER || "http://127.0.0.1:3735";
exports.serverUrl = serverUrl;

// A new account of the test's own, so that tests don't see each other's data
exports.newAccount = async (prefix) => {
  const username = `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const password = `${username}-password`;
  const etebase = await Etebase.Account.signup({ username, email: `${username}@example.invalid` }, password, serverUrl);
  return { username, password, etebase };
};

// A local TCP proxy to the server: the devices' network. cut() drops its connections and refuses new
// ones (as when the computer goes offline), restore() lets them through again.
exports.network = async () => {
  const target = new URL(serverUrl);
  const sockets = new Set();
  let up = true;
  const server = net.createServer((client) => {
    if (!up) {
      client.destroy();
      return;
    }
    const upstream = net.connect(Number(target.port || 80), target.hostname);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
      s.on("error", () => undefined);
    }
    client.pipe(upstream).pipe(client);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    cut() {
      up = false;
      for (const s of sockets) {
        s.destroy();
      }
    },
    restore() {
      up = true;
    },
    close: () => new Promise((resolve) => {
      for (const s of sockets) {
        s.destroy();
      }
      server.close(resolve);
    }),
  };
};

// A device (a process with the app's store), logged in to the account through the network. Its
// commands are device.js's, each a function that gives a promise of its result.
exports.device = async (account, network) => {
  const child = fork(path.join(__dirname, "device.js"), { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const waiting = new Map();
  let next = 0;
  // (a device that ends, e.g. crashed, fails what it was asked instead of leaving the test waiting)
  child.on("exit", (code) => {
    for (const { reject } of waiting.values()) {
      reject(new Error(`the device ended (${code})`));
    }
    waiting.clear();
  });
  child.on("message", ({ id, result, error }) => {
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    (error) ? reject(new Error(error)) : resolve(result);
  });
  const call = (command, args) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    child.send({ id, command, args });
  });
  const device = new Proxy({ close: () => child.kill() }, {
    // (not "then": the device isn't a promise)
    get: (target, key) => (key in target) ? target[key] : (key === "then") ? undefined : (args) => call(key, args),
  });
  try {
    await device.login({ username: account.username, password: account.password, serverUrl: network.url });
  } catch (e) {
    device.close();
    throw e;
  }
  return device;
};

// Two devices of the account on a network of their own, closed when the test ends (also when making
// the second one fails)
exports.devices = async (t, account) => {
  const net = await exports.network();
  const made = [];
  t.after(async () => {
    for (const d of made) {
      d.close();
    }
    await net.close();
  });
  made.push(await exports.device(account, net));
  made.push(await exports.device(account, net));
  return { net, A: made[0], B: made[1] };
};

// The names of the account's notebooks on the server
exports.serverNotebooks = async (account) => {
  const colMgr = account.etebase.getCollectionManager();
  const list = await colMgr.list("etebase.md.note");
  return list.data.filter((c) => !c.isDeleted).map((c) => c.getMeta().name).sort();
};
