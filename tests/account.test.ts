import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEmail, validateNewPassword, validateUsername } from "../lib/account";

test("new password rules", () => {
  assert.match(validateNewPassword("short", "short")!, /at least 8/);
  assert.match(validateNewPassword("longenough1", "longenough2")!, /match/);
  assert.match(validateNewPassword("sameasold", "sameasold", "sameasold")!, /different/);
  assert.match(validateNewPassword("        ", "        ")!, /spaces/);
  assert.match(validateNewPassword("x".repeat(129), "x".repeat(129))!, /too long/);
  assert.equal(validateNewPassword("longenough1", "longenough1", "arnab"), null);
});
test("username + email", () => {
  assert.equal(validateUsername("arnab"), null);
  assert.equal(validateUsername("a.b_c9"), null);
  assert.ok(validateUsername("ab")); assert.ok(validateUsername("has space")); assert.ok(validateUsername("x".repeat(31)));
  assert.equal(validateEmail("a@b.co"), null);
  for (const bad of ["", "a@b", "a b@c.de", "@x.com", "a@.c"]) assert.ok(validateEmail(bad), bad);
});
