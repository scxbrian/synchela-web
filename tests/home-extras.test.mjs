import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser } from "./env.mjs";

const memory = () => {
  const m = new Map();
  globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test("Arrange Home keeps the saved order and puts a new section at the end", async () => {
  installBrowser(); memory();
  const { parseLayout, readLayout, saveLayout, sectionStyle } = await import("../app/js/lib/home-layout.js");
  const l = parseLayout("recent:1,accounts:0,bogus:1");
  assert.deepEqual(l.slice(0, 2), [["recent", true], ["accounts", false]]);
  assert.equal(l.length, 6);
  saveLayout("u1", l);
  assert.deepEqual(readLayout("u1"), l);
  assert.deepEqual(sectionStyle(l, "accounts"), { order: 2, hidden: true });
});

test("a step ticks itself off when its page is opened, and fees count on their own", async () => {
  installBrowser(); memory();
  const { noteRoute, readLocal } = await import("../app/js/lib/home-layout.js");
  noteRoute("u2", "bill", { id: "x" });
  noteRoute("u2", "figure", { id: "fees" });
  noteRoute("u2", "rewind");
  assert.deepEqual(readLocal("u2").tried.sort(), ["bill-page", "fees", "pulse"]);
});

test("Hela Pulse is last month until the 25th, then this one", async () => {
  installBrowser();
  const { pulseMonth } = await import("../app/js/views/wrapped.js");
  assert.deepEqual(pulseMonth("2026-12-23"), [2026, 11]);
  assert.deepEqual(pulseMonth("2026-12-25"), [2026, 12]);
  assert.deepEqual(pulseMonth("2027-01-05"), [2026, 12]);
});

test("the slides follow the phone's: fees only when there were some", async () => {
  installBrowser();
  const { slides } = await import("../app/js/views/wrapped.js");
  const base = { kind: "pulse", year: 2026, month: 11, transactions: 40, income_minor: 5000000, spent_minor: 3000000, saved_minor: 500000, fees_minor: 0,
    top_categories: [{ name: "Food", minor: 1000000, share: 33 }], personality: { title: "The Planner", line: "You plan ahead." } };
  const names = slides(base, "Wanjiru").map((s) => String(s.body));
  assert.ok(names[0].includes("Wanjiru, this was") && names[0].includes("Your November in money"));
  assert.ok(!names.some((b) => b.includes("Fees took")));
  assert.ok(slides({ ...base, fees_minor: 12000 }, null).some((s) => String(s.body).includes("Fees took")));
});

test("Phones and numbers groups lines by phone, and a stopped line stops the phone", async () => {
  installBrowser();
  const { byPhone } = await import("../app/js/views/phones.js");
  const l = (id, phone, slot, stopped = false) => ({ id, phone, slot, device_name: `Phone ${phone}`, stopped, seen_at: `2026-12-2${slot}T10:00:00` });
  const phones = byPhone([l("a", "p1", 0), l("b", "p1", 1, true), l("c", "p2", 0)]);
  assert.equal(phones.length, 2);
  assert.equal(phones[0].lines.length, 2);
  assert.equal(phones[0].stopped, true);
  assert.equal(phones[1].stopped, false);
});
