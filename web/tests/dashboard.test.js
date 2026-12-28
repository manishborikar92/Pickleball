import test from "node:test";
import assert from "node:assert/strict";
import { operationsLinks } from "../src/config/dashboard-navigation.js";
import { bookingApiQuery, parseMyBookingsQuery, myBookingsHref } from "../src/lib/schemas/my-bookings.js";
import { collectionQuery } from "../src/lib/schemas/collection.js";

test("launch navigation never borrows elevated permissions from another venue", () => {
  const launch = { permissions: ["walk_in_entry"] };
  const remote = { permissions: ["manage_bookings", "edit_pricing", "manage_venues"] };
  const links = (venue) => operationsLinks([launch, remote], venue).map(([, key]) => key);
  assert.deepEqual(links(launch), ["overview", "bookings", "users", "documentation"]);
  assert.deepEqual(links(null), ["overview", "users", "documentation"]);
});

test("grouped navigation round trips only supported values", () => {
  const { query } = parseMyBookingsQuery({ group: "past", status: "completed", page: "3" });
  assert.equal(bookingApiQuery(query).get("group"), "past");
  assert.equal(myBookingsHref(query), "/dashboard/bookings?page=3&status=completed&group=past");
  assert.equal(parseMyBookingsQuery({ group: "internal" }).invalid, true);
  assert.deepEqual(collectionQuery({ page: "0", status: ["pending"] }, ["pending"]), { page: 1 });
  assert.deepEqual(collectionQuery({ page: "2", type: "credit_issued" }, ["credit_issued"], "type"),
    { page: 2, type: "credit_issued" });
});
