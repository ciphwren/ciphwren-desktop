// Runs all of the tests in tests/ (or the ones given), one after the other, and sums up. A run of all
// of them starts with an empty test account (E2E_KEEP_DATA=1 keeps what's there), as the notes that
// earlier runs left behind would fill the lists that the tests look for their notes in.
const { spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");
const { api } = require("./lib");
const dir = path.join(__dirname, "tests");
const args = process.argv.slice(2);
// E2E_SHARD=i/n runs only the i-th of n parts (CI runs the parts in parallel). The parts take about
// as long as each other: the longest tests first, each to the part with the least time so far, by the
// seconds in timings.json (a test that isn't in it counts as 60; the summary prints the times to
// update it with).
const [shard, shards] = (process.env.E2E_SHARD || "1/1").split("/").map(Number);
const timings = JSON.parse(fs.readFileSync(path.join(__dirname, "timings.json"), "utf8"));
const part = (all) => {
  const parts = Array.from({ length: shards }, () => ({ time: 0, tests: [] }));
  for (const t of [...all].sort((a, b) => ((timings[b] ?? 60) - (timings[a] ?? 60)) || a.localeCompare(b))) {
    const least = parts.reduce((min, p) => (p.time < min.time ? p : min));
    least.time += timings[t] ?? 60;
    least.tests.push(t);
  }
  return parts[shard - 1].tests.sort();
};
const tests = args.length ? args : part(fs.readdirSync(dir).filter((f) => f.endsWith(".js")));

(async () => {
  if (!args.length && !process.env.E2E_KEEP_DATA) {
    const deleted = await api.reset();
    console.log(`Emptied the test account (deleted ${deleted} notebooks)`);
  }
  const results = [];
  for (const t of tests) {
    console.log(`\n=== ${t}`);
    const start = Date.now();
    const r = spawnSync(process.execPath, [path.join(dir, path.basename(t))], { stdio: "inherit", cwd: __dirname });
    results.push([t, r.status === 0, Math.round((Date.now() - start) / 1000)]);
  }
  console.log("\n=== Summary");
  for (const [t, ok, secs] of results) {
    console.log(`${ok ? "pass" : "FAIL"}  ${String(secs).padStart(4)}s  ${t}`);
  }
  console.log("Times for timings.json:", JSON.stringify(Object.fromEntries(results.map(([t, , secs]) => [t, secs]))));
  process.exit(results.every(([, ok]) => ok) ? 0 : 1);
})().catch((e) => {
  console.log("FAILED", e);
  process.exit(1);
});
