// New versions: which versions count as newer (only releases, X.Y.Z, so development and local builds
// never show a notice), and what the app makes of the local server's /latest-version.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");

const { isNewer, fetchLatestVersion } = require("../src/updateCheck");

test("a newer release", () => {
  assert.equal(isNewer("0.4.0", "0.3.9"), true);
  assert.equal(isNewer("0.3.10", "0.3.9"), true);
  assert.equal(isNewer("1.0.0", "0.99.99"), true);
  assert.equal(isNewer("0.3.9", "0.3.9"), false);
  assert.equal(isNewer("0.3.8", "0.3.9"), false);
  assert.equal(isNewer("0.2.10", "0.10.2"), false);
});

test("anything that isn't a release is never older nor newer", () => {
  for (const [latest, current] of [["0.4.0", "0.3.2-4-gabc-dirty"], ["0.4.0", "(development build)"], ["0.4.0", ""],
    ["0.4.0-rc1", "0.3.0"], ["v0.4.0", "0.3.0"], [null, "0.3.0"], [undefined, "0.3.0"], ["0.4", "0.3.0"]]) {
    assert.equal(isNewer(latest, current), false, `${latest} vs ${current}`);
  }
});

function answer(response) {
  const asked = [];
  global.fetch = async (url, options) => {
    asked.push([url, options.headers["X-Ciphwren-Request"]]);
    if (response instanceof Error) {
      throw response;
    }
    return { ok: response.status === 200, json: async () => JSON.parse(response.body) };
  };
  return asked;
}

test("the local server's answer", async () => {
  const asked = answer({ status: 200, body: "{\"latest\": \"0.4.0\"}" });
  assert.equal(await fetchLatestVersion(false), "0.4.0");
  assert.equal(await fetchLatestVersion(true), "0.4.0");
  assert.deepEqual(asked, [["/latest-version", "version"], ["/latest-version?offline=1", "version"]]);
  answer({ status: 200, body: "{\"latest\": null}" });
  assert.equal(await fetchLatestVersion(true), null);
  // A server without it (development, the Flatpak), or none
  answer({ status: 404, body: "Not found" });
  assert.equal(await fetchLatestVersion(false), undefined);
  answer(new Error("offline"));
  assert.equal(await fetchLatestVersion(false), undefined);
});
