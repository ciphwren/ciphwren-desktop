// Comparing two versions of an item line by line, as the history shows them: which lines both have,
// which were added and which were removed, in their order.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const { diffLines } = require("../src/history");

const same = (text) => ({ text, change: "same" });
const added = (text) => ({ text, change: "added" });
const removed = (text) => ({ text, change: "removed" });

test("identical texts have only lines that are the same", () => {
  assert.deepEqual(diffLines("a\nb\nc", "a\nb\nc"), [same("a"), same("b"), same("c")]);
});

test("lines added at the start, in the middle and at the end are marked added", () => {
  assert.deepEqual(diffLines("b\nd", "a\nb\nc\nd\ne"), [added("a"), same("b"), added("c"), same("d"), added("e")]);
});

test("lines removed at the start, in the middle and at the end are marked removed", () => {
  assert.deepEqual(diffLines("a\nb\nc\nd\ne", "b\nd"), [removed("a"), same("b"), removed("c"), same("d"), removed("e")]);
});

test("a changed line is the newer one added and the older one removed", () => {
  assert.deepEqual(diffLines("Kickoff with design and eng.\n\n- Ship offline mode", "Kickoff with design, eng and support.\n\n- Ship offline mode\n- Cut response times"), [
    added("Kickoff with design, eng and support."),
    removed("Kickoff with design and eng."),
    same(""),
    same("- Ship offline mode"),
    added("- Cut response times"),
  ]);
});

test("an empty older text has every line of the newer one added", () => {
  assert.deepEqual(diffLines("", "a\nb"), [added("a"), added("b")]);
});

test("an empty newer text has every line of the older one removed", () => {
  assert.deepEqual(diffLines("a\nb", ""), [removed("a"), removed("b")]);
});

test("two empty texts have no lines", () => {
  assert.deepEqual(diffLines("", ""), []);
});

test("a newline at the end doesn't start another line, but an empty line before it is one", () => {
  assert.deepEqual(diffLines("a", "a\n"), [same("a")]);
  assert.deepEqual(diffLines("a\n", "a\n\n"), [same("a"), added("")]);
});

test("repeated lines are matched in their order", () => {
  assert.deepEqual(diffLines("x\ny\nx", "x\nx\ny\nx"), [same("x"), added("x"), same("y"), same("x")]);
  assert.deepEqual(diffLines("- item\n- item\n- item", "- item\n- item"), [same("- item"), same("- item"), removed("- item")]);
});

test("lines can end with Windows line endings, which aren't part of the line", () => {
  assert.deepEqual(diffLines("BEGIN:VEVENT\r\nLOCATION:Room 2\r\nEND:VEVENT\r\n", "BEGIN:VEVENT\r\nLOCATION:Main room\r\nEND:VEVENT\r\n"), [
    same("BEGIN:VEVENT"),
    added("LOCATION:Main room"),
    removed("LOCATION:Room 2"),
    same("END:VEVENT"),
  ]);
});

test("the same lines with different line endings are the same", () => {
  assert.deepEqual(diffLines("a\r\nb", "a\nb"), [same("a"), same("b")]);
});

test("texts too long to compare are shown as the newer one, unmarked", () => {
  const older = Array.from({ length: 2001 }, (_, i) => `old ${i}`).join("\n");
  const newer = Array.from({ length: 2000 }, (_, i) => `new ${i}`).join("\n");
  const ret = diffLines(older, newer);
  assert.equal(ret.length, 2000);
  assert.deepEqual(ret[0], same("new 0"));
  assert.deepEqual(ret[1999], same("new 1999"));
});
