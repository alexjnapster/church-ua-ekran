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
  const other = run([[ain([row()]), T], [ain([], [{ type: "air_raid", level: "hromada", title: "Сусідня", uid: "777", finished_at: "2026-12-15T15:40:00Z" }]), T + 1]]);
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
// fresh data without the row says «Чекаємо на офіційний відбій»; a pre-1.2.13 save older than 15 min is not restored
test("held without uid: o:<start> key, official end by key, waiting line on fresh data", () => {
  const pub = A.next({ on: false }, { kind: "public", on: true, since: T }, T, P);
  const key = "o:" + Math.floor(T / 1000);
  assert.equal(A.heldParam(pub), key);
  const quiet = A.next(pub, ain([]), T + 30000, P);
  assert.equal(quiet.on, true);
  assert.ok(A.view(quiet, T + 30000).lines.some((l) => l.text === "Чекаємо на офіційний відбій"));
  const end = A.next(pub, ain([], [{ type: "air_raid", level: "oblast", title: P, uid: null, finished_at: "2026-12-15T15:40:00Z", held: key }]), T + 60000, P);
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
  assert.equal(A.next(live, { kind: "public", on: true, since: T }, T + 300000, P).since, T); // same alert continues
  assert.equal(A.next(live, { kind: "public", on: true, since: T + 30000 }, T + 300000, P).since, T); // clock jitter
});
// KIOSK-ALERTS-HELD-04: the TV on 18 Dec (1.2.27): Monday's uid-less alert, re-confirmed by the public source all day,
// restored after a restart, then tonight's alert, then the oblast all-clear
test("real held state: Monday's alert, restart, new alert, all-clear", () => {
  const mon = Date.parse("2026-12-15T08:03:00Z"), a1740 = Date.parse("2026-12-18T15:40:00Z"), end = Date.parse("2026-12-18T16:00:20Z");
  // saved by 1.2.26: public source, Monday's start, last confirmed a minute before the install
  const saved = { on: true, level: "red", src: "public", type: "air_raid", uid: null, oblastUid: null, title: null, lvl: "oblast", raion: null,
    place: P, since: mon, reasons: [], unavailable: false, awaiting: false, warn: null, endedAt: 0, at: a1740 + 18 * 60000, known: true };
  let st = A.restore(JSON.parse(JSON.stringify(saved)), a1740 + 19 * 60000);
  assert.equal(st.on, true);
  st = A.next(st, { kind: "public", on: true, since: a1740 }, a1740 + 19 * 60000, P);
  assert.equal(st.since, a1740, "tonight's alert shows its own start");
  assert.match(A.view(st, a1740 + 19 * 60000).lines.find((l) => l.cls === "when").text, /^триває 19 хв/);
  st = A.next(st, { kind: "public", on: false, since: end }, end + 30000, P);
  assert.equal(st.on, false, "the oblast all-clear ends it");
  assert.equal(A.view(st, end + 30000).title, "Відбій тривоги");
  // the same save, but the all-clear came while the app was off: the first poll ends it
  const off = A.next(A.restore(JSON.parse(JSON.stringify(saved)), end + 60000), { kind: "public", on: false, since: end }, end + 60000, P);
  assert.equal(off.on, false);
});
test("public quiet never ends a hromada alert or a quiet without a newer change time", () => {
  const h = run([[ain([row()]), T]]);
  assert.equal(A.next(h, { kind: "public", on: false, since: T + 600000 }, T + 700000, P).on, true);
  const pub = A.next({ on: false }, { kind: "public", on: true, since: T }, T, P);
  assert.equal(A.next(pub, { kind: "public", on: false, since: null }, T + 60000, P).on, true);
  assert.equal(A.next(pub, { kind: "public", on: false, since: T - 60000 }, T + 60000, P).on, true);
  assert.equal(A.next(pub, { kind: "unavailable" }, T + 60000, P).on, true);
});
test("every saved shape from 1.2.12–1.2.27 restores without throwing and a later start is a new alert", () => {
  const old = T - 79 * 3600000;
  const shapes = [
    { on: true, src: "ain", type: "air_raid", since: old, at: old },                                  // 1.2.12 (no known)
    { on: true, src: "public", type: "air_raid", since: old, at: old },
    { on: true, src: "public", type: "air_raid", since: old, at: T - 60000, known: true },              // 1.2.25/26
    { on: true, src: "public", type: "air_raid", since: old, at: T - 60000, known: true, awaiting: true }, // 1.2.27
    { on: true, src: "ain", type: "air_raid", uid: "9001", since: old, at: T - 60000, known: true, lvl: "hromada" },
  ];
  shapes.forEach((sv) => {
    const r = A.restore(sv, T);
    const st = A.next(r, { kind: "public", on: true, since: T - 5 * 60000 }, T, P);
    assert.equal(st.since, T - 5 * 60000, JSON.stringify(sv));
  });
});

test("a save without a source is treated as the public oblast alert and ends on its all-clear", () => {
  const mon = Date.parse("2026-12-15T08:03:00Z"), end = Date.parse("2026-12-18T16:00:20Z");
  const saved = { on: true, type: "air_raid", since: mon, at: end - 60000, known: true, awaiting: true };
  const r = A.restore(saved, end);
  assert.equal(r.src, "public");
  assert.equal(A.heldParam(r), "o:" + Math.floor(mon / 1000));
  assert.equal(A.next(r, { kind: "public", on: false, since: end }, end + 1000, P).on, false);
  assert.equal(A.next(r, { kind: "public", on: true, since: end - 30000 }, end + 1000, P).since, end - 30000);
});
// KIOSK-ALERTS-HELD-05: last week's end of the same hromada, or the end of its yellow level, never ends today's alert
test("an older end or a yellow end of the same place is not an all-clear", () => {
  const own = (o) => ({ type: "air_raid", level: "hromada", title: "Тестова громада", uid: "9001", ...o });
  const old = run([[ain([row()]), T], [ain([], [own({ finished_at: "2026-12-14T10:00:00Z" })]), T + 30000]]);
  assert.equal(old.on, true);
  assert.ok(!old.endedAt);
  const yellow = run([[ain([row()]), T], [ain([], [own({ finished_at: "2026-12-15T15:40:00Z", alert_level: "yellow" })]), T + 30000]]);
  assert.equal(yellow.on, true);
  const both = run([[ain([row()]), T], [ain([], [own({ finished_at: "2026-12-14T10:00:00Z" }), own({ finished_at: "2026-12-15T15:40:00Z" })]), T + 3000000]]);
  assert.equal(both.on, false);
  assert.ok(both.endedAt);
});
test("KIOSK-ALERTS-QUIET-01: the source's own «no alert here» takes the card away after 3 min, without «Відбій»; a gap or an odd answer starts again", () => {
  const q = (t, o = {}) => [{ ...ain([]), quiet: ["9001"], ...o }, T + t * 1000];
  const steps = [[ain([row()]), T]]; for (let t = 30; t <= 210; t += 30) steps.push(q(t));
  assert.equal(run(steps).on, true);
  const st = run(steps.concat([q(240)])); assert.equal(st.on, false); assert.equal(A.view(st, T + 240000), null);
  assert.equal(run(steps.concat([q(220, { reliable: false }), q(240)])).on, true);
  assert.equal(run(steps.concat([[{ kind: "unavailable" }, T + 220000], q(240)])).on, true);
  assert.equal(run(steps.concat([q(900)])).on, true);
});
