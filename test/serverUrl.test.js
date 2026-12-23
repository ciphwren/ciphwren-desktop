// The URL of a server: it has to be http(s) with a host, and https unless the server is on this
// device or the local network.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateServerUrl } = require("../src/helpers");

const notUrl = "Must be a URL like https://example.com";
const needsHttps = "Has to start with https://. Only servers on the local network can be used without it.";

test("https URLs are accepted, with or without a port, path or trailing slash", () => {
  assert.equal(validateServerUrl("https://example.com"), undefined);
  assert.equal(validateServerUrl("https://example.com/"), undefined);
  assert.equal(validateServerUrl("https://example.com:8443/etebase/"), undefined);
  assert.equal(validateServerUrl("HTTPS://Example.COM"), undefined);
});

test("what isn't an http(s) URL with a host is refused", () => {
  assert.equal(validateServerUrl("example.com"), notUrl);
  assert.equal(validateServerUrl("ftp://example.com"), notUrl);
  assert.equal(validateServerUrl("https://"), notUrl);
  assert.equal(validateServerUrl("https://example.com:port"), notUrl);
  assert.equal(validateServerUrl("https://user@example.com"), notUrl);
  assert.equal(validateServerUrl(""), notUrl);
});

test("http is refused for servers elsewhere", () => {
  assert.equal(validateServerUrl("http://example.com"), needsHttps);
  assert.equal(validateServerUrl("http://11.0.0.1"), needsHttps);
  assert.equal(validateServerUrl("http://[2001:db8::1]/"), needsHttps);
});

test("http is refused for hosts that only start like a local one", () => {
  assert.equal(validateServerUrl("http://127.0.0.1.evil.com"), needsHttps);
  assert.equal(validateServerUrl("http://localhost.evil.com"), needsHttps);
  assert.equal(validateServerUrl("http://192.168.1.evil.com"), needsHttps);
});

test("http is accepted for this device", () => {
  assert.equal(validateServerUrl("http://localhost:8766/"), undefined);
  assert.equal(validateServerUrl("http://etebase.localhost"), undefined);
  assert.equal(validateServerUrl("http://127.0.0.1:8033"), undefined);
  assert.equal(validateServerUrl("http://[::1]:8080/"), undefined);
});

test("http is accepted for the private address ranges and .local names", () => {
  assert.equal(validateServerUrl("http://10.1.2.3"), undefined);
  assert.equal(validateServerUrl("http://192.168.1.5/"), undefined);
  assert.equal(validateServerUrl("http://169.254.0.1"), undefined);
  assert.equal(validateServerUrl("http://172.16.0.1"), undefined);
  assert.equal(validateServerUrl("http://172.31.255.1"), undefined);
  assert.equal(validateServerUrl("http://nas.local:8000"), undefined);
});

test("http is refused just outside 172.16.0.0/12", () => {
  assert.equal(validateServerUrl("http://172.15.0.1"), needsHttps);
  assert.equal(validateServerUrl("http://172.32.0.1"), needsHttps);
});
