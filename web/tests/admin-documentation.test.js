import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { adminDestination, adminTabDefinitions } from "../src/lib/admin-navigation.js";
import { operationsLinks } from "../src/config/dashboard-navigation.js";
import { articles } from "../src/lib/admin-documentation/articles.js";
import { documentationTopics, topics } from "../src/lib/admin-documentation/topics.js";
import { searchTopics } from "../src/lib/admin-documentation/search.js";
import { screenshots } from "../src/lib/admin-documentation/screenshots.js";

const staff = { role: "staff", venueId: "a", permissions: ["manage_bookings", "walk_in_entry"] };
const manager = { ...staff, role: "manager", permissions: [...staff.permissions, "edit_pricing", "edit_schedule", "issue_credits"] };
const root = { ...manager, role: "super_admin", permissions: [...manager.permissions, "manage_courts", "manage_venues"] };
const guide = launch => documentationTopics({ role: launch.role, venueRoles: [launch] }, launch);

test("each admin page and tab has a complete guide and a supported destination", () => {
  const index = guide(root);
  const ids = index.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.toSorted(), Object.keys(articles).sort());
  for (const [, page] of operationsLinks([root], root)) {
    if (page === "documentation") continue;
    for (const [tab] of adminTabDefinitions[page] ?? [[undefined]]) {
      assert.ok(index.some(item => item.page === page && item.tab === tab), page + " " + tab);
    }
  }
  for (const { id, href } of index) {
    const entry = articles[id];
    assert.ok(entry.access && entry.purpose && entry.steps.length && entry.fields.length, id);
    if (href) assert.equal(adminDestination(href), href);
  }
});

test("search only covers the topics authorized for the current role", () => {
  const restricted = ["accounts", "invitations", "courts", "phone", "delivery"];
  const management = ["cancellation", "credits", "configuration", "hours", "exceptions", "rates", "rules", "coupons"];
  assert.deepEqual(guide(manager).map(item => item.id), topics.map(item => item.id).filter(id => !restricted.includes(id)));
  assert.deepEqual(guide(staff).map(item => item.id), topics.map(item => item.id).filter(id => ![...restricted, ...management].includes(id)));
  assert.equal(searchTopics(guide(staff), "manual credit").length, 0);
  assert.deepEqual(searchTopics(guide(manager), "  CASH   Walk-in ").map(item => item.id), ["walk-in"]);
  assert.equal(searchTopics(guide(root), "  ").length, topics.length);
  assert.equal(searchTopics(guide(root), "nothing-matches-this").length, 0);
  assert.deepEqual(guide({ ...root, role: "customer" }), []);
  assert.deepEqual(guide({ ...root, permissions: ["view_own_bookings"] }), []);
  assert.deepEqual(documentationTopics({ role: root.role, venueRoles: [root], forcePasswordChange: true }, root), []);
});

test("a second venue cannot grant launch operations or combine permissions across assignments", () => {
  const other = { ...root, venueId: "b" };
  const session = { role: root.role, venueRoles: [staff, other] };
  const index = documentationTopics(session, staff);
  assert.equal(index.some(item => ["delivery", "hours", "courts", "cancellation"].includes(item.id)), false);
  assert.equal(index.find(item => item.id === "phone").href, "/admin/users?tab=customers&venue=b");
  assert.equal(index.find(item => item.id === "accounts").href, "/admin/users?tab=accounts&venue=b");
  assert.equal(documentationTopics(session, null).some(item => item.page === "bookings"), false);
  const limited = { ...root, role: "manager" };
  assert.equal(guide(limited).some(item => item.id === "invitations"), false);
});

test("private screenshot references match reviewed files and valid topics", async () => {
  assert.deepEqual([...new Set(screenshots.map(item => item.topic))].sort(), Object.keys(articles).sort());
  assert.equal(new Set(screenshots.map(item => item.id)).size, screenshots.length);
  const directory = new URL("../src/lib/admin-documentation/images/", import.meta.url);
  const files = await readdir(directory);
  assert.deepEqual(files.sort(), screenshots.map(image => image.id + ".webp").sort());
  for (const image of screenshots) {
    assert.match(image.id, /^[a-z0-9-]+$/);
    assert.ok(articles[image.topic] && image.alt && image.caption && image.width > 0 && image.height > 0);
    assert.ok((image.requires || []).every(id => articles[id]));
    for (const [left, top, label] of image.callouts ?? []) {
      assert.match(left, /^\d{1,2}%$/);
      assert.match(top, /^\d{1,2}%$/);
      assert.ok(label);
    }
    const bytes = await readFile(new URL(image.id + ".webp", directory));
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  }
});
