const { test } = require("node:test");
const assert = require("node:assert/strict");
const { OFFICIAL, serverOrigin } = require("./address.cjs");

test("typed server addresses become origins", () => {
  for (const [typed, origin] of [
    ["", OFFICIAL],
    ["192.168.0.5:3000", "http://192.168.0.5:3000"],
    ["localhost:3000", "http://localhost:3000"],
    ["gamebox:3000/#ABCDE", "http://gamebox:3000"],
    ["example.org", "https://example.org"],
    ["http://example.org:8080/x", "http://example.org:8080"],
    ["file:///etc/passwd", null],
    ["javascript://alert", null],
    ["http://", null],
  ]) assert.equal(serverOrigin(typed), origin, typed);
});
