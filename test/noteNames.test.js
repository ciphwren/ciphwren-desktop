// The name a note is saved with: its title, or else its first line without the Markdown that starts
// it, or else "Untitled".
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const { nameFromContent, noteName } = require("../src/notes");

test("a note without a title is named after its first line", () => {
  assert.equal(nameFromContent("Shopping\nmilk and bread"), "Shopping");
});

test("blank lines and spaces before the first line are skipped", () => {
  assert.equal(nameFromContent("\n  \n   Hello there  \nmore"), "Hello there");
});

test("the Markdown that starts the line is left out", () => {
  assert.equal(nameFromContent("# Ideas\n\nmore text"), "Ideas");
  assert.equal(nameFromContent("###### Deep heading"), "Deep heading");
  assert.equal(nameFromContent("> A quote"), "A quote");
  assert.equal(nameFromContent("- An item"), "An item");
  assert.equal(nameFromContent("* [x] A done task"), "A done task");
  assert.equal(nameFromContent("+ [ ] A task"), "A task");
  assert.equal(nameFromContent("12. A numbered item"), "A numbered item");
});

test("bold, strikethrough and code marks are left out of the name", () => {
  assert.equal(nameFromContent("**Bold** and more"), "Bold and more");
  assert.equal(nameFromContent("A **bold** and __this__, ~~gone~~ `code`"), "A bold and this, gone code");
});

test("a long first line is cut at 60 characters, with an ellipsis", () => {
  assert.equal(nameFromContent("a".repeat(60)), "a".repeat(60));
  assert.equal(nameFromContent("a".repeat(61)), "a".repeat(60) + "…");
  assert.equal(nameFromContent("a".repeat(59) + " bcd"), "a".repeat(59) + "…");
});

test("empty content, or only Markdown, gives no name", () => {
  assert.equal(nameFromContent(""), "");
  assert.equal(nameFromContent("\n \n"), "");
  assert.equal(nameFromContent("# "), "");
  assert.equal(nameFromContent("-"), "");
});

test("a first line that's an empty list item gives no name, rather than the next line", () => {
  assert.equal(nameFromContent("*\nmore"), "");
  assert.equal(noteName("", "-\nmore"), "Untitled");
});

test("the title comes first, without its spaces", () => {
  assert.equal(noteName("  My title ", "# Something else"), "My title");
});

test("without a title, the first line is the name", () => {
  assert.equal(noteName("   ", "# Ideas\nmore"), "Ideas");
});

test("without a title or a first line, the note is Untitled", () => {
  assert.equal(noteName("", ""), "Untitled");
  assert.equal(noteName(" ", "#\n\n"), "Untitled");
});
