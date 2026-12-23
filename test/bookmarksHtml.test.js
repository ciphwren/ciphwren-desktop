// The bookmark files of browsers (the "Netscape" format): reading the ones Firefox and Chrome export
// (titles, links, folders and tags, when they were saved, notes, the links that can't be saved and
// why), and writing a list as one, which reads back the same.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const { bookmarksToHtml, readBookmarksHtml } = require("../src/bookmarks");

// As Firefox exports it: the menu and toolbar folders, tags, descriptions and its own "place:" links
const firefox = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'none'; img-src data: *; object-src 'none'"></meta>
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks Menu</H1>

<DL><p>
    <DT><A HREF="place:parent=menu________&sort=12" ADD_DATE="1700000000" LAST_MODIFIED="1700000000">Recent Tags</A>
    <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks Toolbar</H3>
    <DL><p>
        <DT><A HREF="https://www.mozilla.org/en-US/firefox/" ADD_DATE="1741910400" LAST_MODIFIED="1741910401" ICON_URI="https://www.mozilla.org/favicon.ico" TAGS="browser,Open Source">Firefox &amp; friends</A>
        <DD>The browser
        <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001">Cooking Ideas</H3>
        <DL><p>
            <DT><A HREF="https://recipes.example.org/soup" ADD_DATE="1741910400000000">Soup &lt;quick&gt; &#8211; &#x263A;</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="javascript:alert(document.title)" ADD_DATE="1700000000">Show title</A>
</DL>
`;

// As Chrome exports it: the bookmarks bar and other bookmarks, without tags or descriptions
const chrome = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://en.wikipedia.org/wiki/Spreewald" ADD_DATE="1741910400" ICON="data:image/png;base64,iVBORw0KGgo=">Spreewald - Wikipedia</A>
        <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001">Travel</H3>
        <DL><p>
            <DT><A HREF="https://maps.example.com/berlin" ADD_DATE="1741910400">Berlin map</A>
            <DT><A HREF="chrome://settings/">Settings</A>
            <DT><A HREF="data:text/html,%3Cb%3Ehi%3C%2Fb%3E">A data page</A>
        </DL><p>
    </DL><p>
    <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001">Other bookmarks</H3>
    <DL><p>
        <DT><A HREF="https://en.wikipedia.org/wiki/Spreewald/" ADD_DATE="1741910400">Spreewald again</A>
        <DT><A HREF="">No link</A>
        <DT><A HREF="mailto:someone@example.com">Write to someone</A>
    </DL><p>
</DL><p>
`;

test("Firefox's file: its titles, links, tags, notes and when they were saved", () => {
  const { bookmarks } = readBookmarksHtml(firefox);
  assert.deepEqual(bookmarks, [
    { url: "https://www.mozilla.org/en-US/firefox/", title: "Firefox & friends", note: "The browser", tags: ["browser", "open-source"], created: 1741910400000 },
    { url: "https://recipes.example.org/soup", title: "Soup <quick> – ☺", note: "", tags: ["cooking-ideas"], created: 1741910400000 },
  ]);
});

test("the browser's own folders aren't made tags, and the other folders are", () => {
  const { bookmarks } = readBookmarksHtml(chrome);
  assert.deepEqual(bookmarks.map((x) => [x.url, x.tags]), [
    ["https://en.wikipedia.org/wiki/Spreewald", []],
    ["https://maps.example.com/berlin", ["travel"]],
    ["mailto:someone@example.com", []],
  ]);
});

test("a link that's in the file twice is one bookmark, with the tags of both", () => {
  const { bookmarks } = readBookmarksHtml(`<DL><p>
<DT><H3>News</H3><DL><p><DT><A HREF="https://example.com/a">A</A></DL><p>
<DT><H3>Work</H3><DL><p><DT><A HREF="http://www.example.com/a/" TAGS="daily">A again</A></DL><p>
</DL><p>`);
  assert.deepEqual(bookmarks, [{ url: "https://example.com/a", title: "A", note: "", tags: ["news", "work", "daily"], created: undefined }]);
});

test("when it was saved is read in seconds, milliseconds or microseconds", () => {
  const created = (date) => readBookmarksHtml(`<DT><A HREF="https://example.com/" ADD_DATE="${date}">A</A>`).bookmarks[0].created;
  assert.equal(created("1741910400"), 1741910400000);
  assert.equal(created("1741910400123"), 1741910400123);
  assert.equal(created("1741910400123456"), 1741910400123);
  assert.equal(created("0"), undefined);
  assert.equal(created("soon"), undefined);
});

test("links that can't be saved are skipped, with why and on which line", () => {
  assert.deepEqual(readBookmarksHtml(firefox).skipped, [
    { title: "Recent Tags", reason: "is a link that can't be saved (place:)", line: 12 },
    { title: "Show title", reason: "is a link that can't be saved (javascript:)", line: 22 },
  ]);
  assert.deepEqual(readBookmarksHtml(chrome).skipped, [
    { title: "Settings", reason: "is a link that can't be saved (chrome:)", line: 15 },
    { title: "A data page", reason: "is a link that can't be saved (data:)", line: 16 },
    { title: "No link", reason: "has no link", line: 22 },
  ]);
});

test("a list is written as a browser's bookmark file, in a folder named after it, escaped", () => {
  const html = bookmarksToHtml("Work & <fun>", [
    { colUid: "c", uid: "1", title: "Tom & \"Jerry\" <3", url: "https://example.com/?a=1&b=\"2\"", note: "Watch <later> & again", tags: ["cartoons", "tv"], created: 1741910400999, mtime: 1741910460000 },
    { colUid: "c", uid: "2", title: "", url: "https://www.example.org/x", note: "", tags: [], created: 1741910400000, mtime: 1741910400000 },
  ]);
  assert.equal(html, `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3>Work &amp; &lt;fun&gt;</H3>
    <DL><p>
        <DT><A HREF="https://example.com/?a=1&amp;b=&quot;2&quot;" ADD_DATE="1741910400" LAST_MODIFIED="1741910460" TAGS="cartoons,tv">Tom &amp; &quot;Jerry&quot; &lt;3</A>
        <DD>Watch &lt;later&gt; &amp; again
        <DT><A HREF="https://www.example.org/x" ADD_DATE="1741910400" LAST_MODIFIED="1741910400">example.org</A>
    </DL><p>
</DL><p>
`);
});

test("a written list reads back the same, with the list's name as a tag", () => {
  const list = [
    { colUid: "c", uid: "1", title: "Tom & \"Jerry\" <3", url: "https://example.com/?a=1&b=\"2\"", note: "Watch <later> & again", tags: ["cartoons", "tv"], created: 1741910400000, mtime: 1741910460000 },
    { colUid: "c", uid: "2", title: "Café ☕", url: "ftp://files.example.net/readme.txt", note: "First line\n\nThird  line", tags: [], created: 1600000000000, mtime: 1600000000000 },
  ];
  assert.deepEqual(readBookmarksHtml(bookmarksToHtml("Work links", list)), {
    bookmarks: [
      { url: "https://example.com/?a=1&b=\"2\"", title: "Tom & \"Jerry\" <3", note: "Watch <later> & again", tags: ["work-links", "cartoons", "tv"], created: 1741910400000 },
      { url: "ftp://files.example.net/readme.txt", title: "Café ☕", note: "First line\n\nThird line", tags: ["work-links"], created: 1600000000000 },
    ],
    skipped: [],
  });
});
