// KIOSK-ALERTS-SAFETY smoke tests for assets/www/alert-state.js on every APK build (the full suite lives in Church UA:
// src/lib/screens/__tests__/ekran-alert-state.test.ts). Synthetic data only. Run: node --test tools/alert-state.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../assets/www/alert-state.js");
const P = "Тестова область";
const row = (o = {}) => ({ type: "air_raid", level: "hromada", title: "Тестова громада", uid: "9001", oblast_uid: "90", since: "2026-12-15T14:55:00Z", alert_level: "red", reasons: [], ...o });
const ain = (alerts, ended = [], reliable = true) => ({ kind: "ain", reliable, alerts, ended });
const T = Date.parse("2026-12-15T15:00:00Z");
function run(steps) { let st = { on: false }; steps.forEach(([ev, t]) => { st = A.next(st, ev, t, P); }); return st; }

test("confirmed alert, fresh empty, fresh empty: the alert stays, no «Відбій»", () => {
  const st = run([[ain([row()]), T], [ain([]), T + 30000], [ain([]), T + 60000]]);
  const v = A.view(st, T + 60000);
  assert.equal(st.on, true);
  assert.equal(v.tone, "red");
  assert.ok(!st.endedAt);
});
test("yellow alone is not a declared alert", () => {
  const st = run([[ain([row({ alert_level: "yellow" })]), T]]);
  assert.equal(st.on, false);
  assert.equal(A.view(st, T).tone, "yellow");
});
test("only an official end of the same place ends it", () => {
  const other = run([[ain([row()]), T], [ain([], [{ type: "air_raid", level: "hromada", title: "Сусідня", uid: "777", finished_at: "x" }]), T + 1]]);
  assert.equal(other.on, true);
  const own = run([[ain([row()]), T], [ain([], [{ type: "air_raid", level: "hromada", title: "Тестова громада", uid: "9001", finished_at: "2026-12-15T15:40:00Z" }]), T + 1]]);
  assert.equal(own.on, false);
  assert.ok(own.endedAt);
});
test("held names the alert on screen for the server's official-end lookup", () => {
  assert.equal(A.heldParam(run([[ain([row()]), T]])), "9001:90");
  assert.equal(A.heldParam({ on: false }), "");
});
