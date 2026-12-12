import assert from "node:assert/strict";
import test from "node:test";
import { isAdminRole, roleHasAccess } from "./roles";

test("Super Admin has access to every role's features", () => {
  assert.equal(roleHasAccess("SUPER_ADMIN", ["ADMIN"]), true);
  assert.equal(roleHasAccess("SUPER_ADMIN", ["INTERN"]), true);
  assert.equal(roleHasAccess("SUPER_ADMIN", ["RESOURCE"]), true);
});

test("Resource uses employee feature permissions without admin or intern access", () => {
  assert.equal(roleHasAccess("RESOURCE", ["EMPLOYEE"]), true);
  assert.equal(roleHasAccess("RESOURCE", ["ADMIN"]), false);
  assert.equal(roleHasAccess("RESOURCE", ["INTERN"]), false);
  assert.equal(roleHasAccess("EMPLOYEE", ["RESOURCE"]), true);
});

test("Admin and Intern permissions remain separate", () => {
  assert.equal(roleHasAccess("ADMIN", ["ADMIN"]), true);
  assert.equal(roleHasAccess("ADMIN", ["INTERN"]), false);
  assert.equal(roleHasAccess("INTERN", ["INTERN"]), true);
  assert.equal(roleHasAccess("INTERN", ["ADMIN"]), false);
  assert.equal(roleHasAccess("ADMIN", ["SUPER_ADMIN"]), false);
});

test("only Admin and Super Admin have Admin-level access", () => {
  assert.equal(isAdminRole("ADMIN"), true);
  assert.equal(isAdminRole("SUPER_ADMIN"), true);
  assert.equal(isAdminRole("EMPLOYEE"), false);
  assert.equal(isAdminRole("RESOURCE"), false);
});
