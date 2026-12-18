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
// KIOSK-ALERTS-HELD-02: an alert without a uid ends only on the server's official end for its o:<start> key;
// fresh data without the row says «Чекаємо офіційний відбій»; a pre-1.2.13 save older than 15 min is not restored
test("held without uid: o:<start> key, official end by key, waiting line on fresh data", () => {
  const pub = A.next({ on: false }, { kind: "public", on: true, since: T }, T, P);
  const key = "o:" + Math.floor(T / 1000);
  assert.equal(A.heldParam(pub), key);
  const quiet = A.next(pub, ain([]), T + 30000, P);
  assert.equal(quiet.on, true);
  assert.ok(A.view(quiet, T + 30000).lines.some((l) => l.text === "Чекаємо офіційний відбій"));
  const end = A.next(pub, ain([], [{ type: "air_raid", level: "oblast", title: P, uid: null, finished_at: "x", held: key }]), T + 60000, P);
  assert.equal(end.on, false);
  assert.ok(end.endedAt);
});
test("a pre-1.2.13 save older than 15 min is not brought back", () => {
  const legacy = { on: true, src: "ain", type: "air_raid", since: T, at: T };
  assert.equal(A.restore(legacy, T + 79 * 3600000).on, false);
  assert.equal(A.restore(legacy, T + 60000).on, true);
});
// KIOSK-ALERTS-HELD-03: a new alert never borrows the start of a held one
test("a new alert after a held one takes its own start", () => {
  const mon = T - 3 * 86400000;
  const heldPub = { on: true, src: "public", type: "air_raid", since: mon, at: mon, known: true, unavailable: true };
  assert.equal(A.next(heldPub, { kind: "public", on: true, since: T }, T + 60000, P).since, T);
  const live = A.next({ on: false }, { kind: "public", on: true, since: T }, T + 1000, P);
  assert.equal(A.next(live, { kind: "public", on: true, since: T + 120000 }, T + 300000, P).since, T); // same alert continues
});
