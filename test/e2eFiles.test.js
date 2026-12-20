// Every browser test is a whole test: it runs its checks through lib.js's run(), so a file that an
// edit emptied or cut short fails here instead of passing unnoticed in e2e CI (the linter passes an
// empty file). Every test also has a time in timings.json, which splits them into CI's parts.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "../e2e/tests");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));

test("every browser test runs its checks", () => {
  const broken = files.filter((f) => {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    return !/^run\(async/m.test(src) || !/\bcheck\(/.test(src);
  });
  assert.deepEqual(broken, []);
});

test("every browser test has a time in timings.json", () => {
  const timings = JSON.parse(fs.readFileSync(path.join(dir, "../timings.json"), "utf8"));
  assert.deepEqual(files.filter((f) => !(f in timings)), []);
});
