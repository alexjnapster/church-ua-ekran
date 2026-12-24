/*
 * KIOSK-ALERTS-SAFETY — what the hall screen may say about alerts, as a pure state machine (ES5, no DOM).
 * Loaded by index.html before app.js (window.AlertState) and by the vitest suite (module.exports).
 *
 * Rules (KIOSK-ALERTS-SAFETY, 15 Dec 2026):
 *  1. A yellow level (alerts.in.ua `alert_level: "yellow"`, «попередня загроза») is never shown as a declared
 *     alert: it is a separate, quieter warning without the shelter line. Only red (or a row without a level,
 *     which is how a declared alert has always been reported) is an alert.
 *  2. A declared alert always carries the shelter instruction, with or without a reason. When a reason
 *     (threat) disappears only its line goes; the alert stays.
 *  3. A declared alert leaves the screen only on an explicit official end (`finished_at`) of the same place
 *     and the same signal; then the screen says «Відбій тривоги». A missing row, an empty answer (fresh or
 *     not), a neighbouring raion, partial / stale / unavailable data, a restart or a change of source is never
 *     an end: the last confirmed alert stays, marked «Дані не оновлюються».
 *  KIOSK-ALERTS-HELD-06 (24 Dec 2026): an alert taken from the public source while Church UA did not answer is held after it
 *  answers again. Then app.js keeps asking the public source too, and its own all-clear (HELD-04 rule) ends it.
 *  4. When there is no trustworthy state and no alert, the screen says «Дані про тривоги недоступні».
 *  KIOSK-ALERTS-HELD-02 (18 Dec 2026): an alert held while fresh, complete data no longer lists it says
 *  «Чекаємо на офіційний відбій» (the data does update); «Дані не оновлюються» only when it really does not. An alert
 *  without an alerts.in.ua uid (public source, or saved by an app before 1.2.13) is sent to the server as
 *  `o:<start>`, and ends only on the official end the server finds for it in alerts.in.ua history.
 *  KIOSK-ALERTS-HELD-04 (18 Dec 2026): such an oblast-wide alert also ends on the public source's own all-clear for
 *  the same oblast (alertnow false, changed after the alert began), and a later reported start is always a new alert.
 *  KIOSK-ALERTS-HELD-05 (22 Dec 2026): an official end counts only when it is red and later than the alert's own start.
 *  KIOSK-ALERTS-QUIET-01 (25 Dec 2026, owner: «turn them off with alerts in UA»): `quiet` names the held alert when alerts.in.ua itself marks its
 *  place «no alert» (a stated N, not a missing row) and the full, fresh list has nothing there, but no end is in its history. Heard on every
 *  answer for 3 minutes, it takes the card away WITHOUT «Відбій», because no official end is known. Any other answer starts the count again.
 */
(function (root, factory) {
  if (typeof module === "object" && module && module.exports) module.exports = factory();
  else root.AlertState = factory();
})(this, function () {
  "use strict";

  var KIND = { air_raid: "Повітряна тривога", artillery_shelling: "Загроза артобстрілу", urban_fights: "Загроза вуличних боїв", chemical: "Хімічна загроза", nuclear: "Радіаційна загроза" };
  var THREAT = {
    ballistic_missiles: "Балістичні ракети", cruise_missiles: "Крилаті ракети", unspecified_missiles: "Ракети",
    drones: "Ударні дрони", guided_aerial_bombs: "Керовані авіабомби", tactic_aircraft_activity: "Тактична авіація",
    strategic_aircraft_activity: "Стратегічна авіація", mig31k_departure: "Зліт МіГ-31К", air_defense: "Працює ППО"
  };
  var SHELTER = "Пройдіть до найближчого укриття";
  var ENDED_MS = 90000;        // «Відбій» stays on screen this long
  var QUIET_MS = 180000, QUIET_N = 4, QUIET_GAP = 120000; // «no alert here» must be heard this long, this often, without a gap
  var RANK = { hromada: 0, city: 0, raion: 1, oblast: 2 };

  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function isRed(a) { return a.alert_level == null || a.alert_level === "red"; }
  // the same place and the same signal: `st` is a screen state (location level in `lvl`), `row` a server row
  function sameSignal(st, row) {
    if (!st || !row || st.type !== row.type) return false;
    if (st.uid && row.uid) return String(st.uid) === String(row.uid);
    return !st.uid && !row.uid && st.lvl === row.level && String(st.title || "") === String(row.title || "");
  }
  function pick(list) {
    // the closest place first (a hromada before its oblast), an air-raid alert before other threats
    return list.slice().sort(function (a, b) {
      return (a.type === "air_raid" ? 0 : 1) - (b.type === "air_raid" ? 0 : 1) || (RANK[a.level] || 0) - (RANK[b.level] || 0);
    })[0] || null;
  }
  function reasons(a) {
    var out = [];
    arr(a && a.reasons).forEach(function (r) { var t = THREAT[r] || null; if (t && out.indexOf(t) < 0) out.push(t); });
    return out.slice(0, 3);
  }
  function fromRow(a, prev, src, now, fallbackPlace) {
    var since = Date.parse(a.since || "");
    var keep = prev && prev.on && (sameSignal(prev, a) || (src === "public" && prev.src === "public"));
    // KIOSK-ALERTS-HELD-03: an alert that began after the held one was last confirmed is a NEW alert with its own start
    // (a held alert from Monday must never lend «з 10:03» to today's alert)
    if (keep && isFinite(since) && prev.at && since > prev.at && (prev.unavailable || prev.awaiting || since - prev.at > 15 * 60000)) keep = false;
    // KIOSK-ALERTS-HELD-04: a start reported later than the held one's start is a new alert, whenever it was last
    // confirmed (the public source re-confirmed Monday's 10:03 all day, so HELD-03 alone kept «з 10:03» at 17:40)
    if (keep && isFinite(since) && isFinite(prev.since) && prev.since > 0 && since - prev.since > 60000) keep = false;
    return {
      on: true, level: "red", src: src, type: KIND[a.type] ? a.type : "air_raid", uid: a.uid || null, oblastUid: a.oblast_uid || (keep && prev.oblastUid) || null,
      title: a.title || null, lvl: a.level || "oblast", raion: a.level === "hromada" || a.level === "city" ? (a.raion || null) : null,
      place: a.level && a.level !== "oblast" ? a.title : fallbackPlace,
      since: keep && prev.since ? prev.since : isFinite(since) ? since : now,
      reasons: reasons(a), unavailable: false, awaiting: false, warn: null, endedAt: 0, at: now, known: true
    };
  }
  function warnOf(list, fallbackPlace) {
    var w = pick(list); if (!w) return null;
    var since = Date.parse(w.since || "");
    return { type: KIND[w.type] ? w.type : "air_raid", place: w.level && w.level !== "oblast" ? w.title : fallbackPlace, reasons: reasons(w),
      raion: w.level === "hromada" || w.level === "city" ? (w.raion || null) : null, since: isFinite(since) ? since : 0 };
  }
  // the last confirmed alert, unchanged, marked as not updated (`at` stays the time it was last confirmed)
  // `fresh`: the data does update and simply no longer lists it, so the screen waits for the official end
  function hold(prev, fresh) {
    var s = {}; for (var k in prev) s[k] = prev[k];
    s.unavailable = !fresh; s.awaiting = !!fresh; s.known = true; s.endedAt = 0; s.quiet = null;
    return s;
  }
  // KIOSK-ALERTS-HELD-05: history lists a whole week, so the same hromada has many finished alerts. Only a red end later
  // than the start of the alert on screen ends it; an older one gave a false «Відбій», and the alert then came back.
  function endsAfter(e, st) {
    if (!e.finished_at || e.alert_level === "yellow") return false;
    var f = Date.parse(e.finished_at);
    return isFinite(f) && (!(st.since > 0) || f > st.since);
  }
  function alertOn(st) { return isObj(st) && st.on && st.level !== "yellow"; }

  /*
   * next(prev, input, now, place) → the new state. `input` is one of
   *   { kind: "ain", reliable: true|false, alerts: [...], ended: [...] }   (rows for this screen's place; `quiet`: held keys, `alerts`
   *                                                                        holds red and yellow rows)
   *   { kind: "public", on: true|false, since: ms|null }                   (oblast-only fallback source)
   *   { kind: "unavailable" }                                              (no answer that can be trusted)
   * `place` is the oblast name used when a row is oblast-wide.
   */
  function next(prev, input, now, place) {
    prev = isObj(prev) ? prev : { on: false };
    if (!isObj(input)) input = { kind: "unavailable" };
    var ended = prev.endedAt && now - prev.endedAt < ENDED_MS ? prev.endedAt : 0;

    if (input.kind === "ain") {
      var rows = arr(input.alerts).concat(arr(input.warnings)).filter(function (a) { return isObj(a) && KIND[a.type] && !a.finished_at; });
      var reds = rows.filter(isRed), yellows = rows.filter(function (a) { return a.alert_level === "yellow"; });
      if (reds.length) {
        // the alert already on screen, if it is still reported, else the closest one
        var same = alertOn(prev) ? reds.filter(function (a) { return sameSignal(prev, a); })[0] : null;
        var s = fromRow(same || pick(reds), prev, "ain", now, place);
        s.unavailable = !input.reliable;
        return s;
      }
      if (alertOn(prev)) {
        // «Відбій» only for the explicit official end of this very place and signal
        var key = heldParam(prev);
        var official = input.reliable && arr(input.ended).some(function (e) {
          return isObj(e) && endsAfter(e, prev) && (sameSignal(prev, e) || (!!e.held && e.held === key && key.indexOf("o:") === 0));
        });
        if (!official) {
          var h = hold(prev, input.reliable), q = isObj(prev.quiet) ? prev.quiet : null;
          if (!input.reliable || !prev.awaiting || arr(input.quiet).indexOf(key.indexOf("o:") === 0 ? key : String(prev.uid)) < 0) return h;
          if (!q || now - q.last > QUIET_GAP || now < q.last) q = { from: now, last: now, n: 0 };
          h.quiet = { from: q.from, last: now, n: q.n + 1 };
          if (h.quiet.n < QUIET_N || now - q.from < QUIET_MS) return h;
          return { on: false, known: true, unavailable: false, warn: warnOf(yellows, place), endedAt: 0, endedPlace: null, at: now };
        }
        return { on: false, known: true, unavailable: false, warn: warnOf(yellows, place), endedAt: now, endedPlace: prev.place, at: now };
      }
      return { on: false, known: true, unavailable: !input.reliable, warn: warnOf(yellows, place), endedAt: ended,
        endedPlace: prev.endedPlace || null, at: now };
    }

    if (input.kind === "public") {
      if (input.on) return fromRow({ type: "air_raid", level: "oblast", since: input.since ? new Date(input.since).toISOString() : null }, prev, "public", now, place);
      // KIOSK-ALERTS-HELD-04: the same oblast-wide signal without a uid (public source, or an app before 1.2.13) ends
      // when the public source reports the oblast's own all-clear: alertnow false with a change time after the alert
      // began. Quiet without such a time, or an alert with a uid (hromada / raion level), is never an end.
      if (alertOn(prev) && !prev.uid && (prev.src === "public" || prev.lvl === "oblast") && isFinite(input.since) && input.since > 0 &&
          isFinite(prev.since) && input.since > prev.since) {
        return { on: false, known: true, unavailable: false, warn: null, endedAt: now, endedPlace: prev.place, at: now };
      }
      // the public source says the oblast is quiet: that is not an official end of a confirmed alert
      if (alertOn(prev)) return hold(prev, true);
      return { on: false, known: true, unavailable: false, warn: null, endedAt: ended, at: now };
    }

    // unavailable
    if (alertOn(prev)) return hold(prev);
    return { on: false, known: true, unavailable: true, warn: null, endedAt: ended, at: now };
  }

  /**
   * held= for the server's official-end lookup (alerts.in.ua history): «uid:oblast_uid» («uid:» when the row had
   * no oblast uid: the server uses the screen's oblast), or «o:<start s>» for an oblast-wide alert without a uid
   * (public source, or saved by an app before 1.2.13); "" when nothing is held
   */
  function heldParam(st) {
    if (!alertOn(st)) return "";
    if (st.src === "ain" && st.uid) return st.uid + ":" + (st.oblastUid || "");
    var t = isFinite(st.since) && st.since > 0 ? st.since : isFinite(st.at) && st.at > 0 ? st.at : 0;
    return t ? "o:" + Math.floor(t / 1000) : "";
  }

  /** The state saved before a restart: a confirmed alert is shown again, marked not updated; nothing else carries over. */
  // A state saved by an app before 1.2.13 (no `known` field) is brought back only within 15 min of its last
  // confirmation: those apps stopped showing an unconfirmed alert after 15 min themselves, but left it in storage,
  // so an older one would come back as an alert the screen never showed (KIOSK-ALERTS-HELD-02, a 79 h «тривога»).
  function restore(saved, now) {
    if (!alertOn(saved)) return { on: false, known: false };
    if (saved.known === undefined && !(saved.at > 0 && (now || Date.now()) - saved.at < 15 * 60000)) return { on: false, known: false };
    var h = hold(saved);
    // KIOSK-ALERTS-HELD-04: a save without a source (apps before 1.2.13, carried on by later ones) was an oblast-wide
    // alert from the public source: say so, so its own all-clear and a later start are recognised
    if (!h.src) { h.src = "public"; if (!h.lvl) h.lvl = "oblast"; }
    return h;
  }

  function hhmm(ms) { var d = new Date(ms); return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(); }

  // KIOSK-ALERTS-DATE-01: an alert that began on another day says so («23.12, 14:03»), or an old one looks like today's
  function began(ms, now) {
    var a = new Date(ms), b = new Date(now);
    return (a.toDateString() === b.toDateString() ? "" : a.getDate() + "." + (a.getMonth() < 9 ? "0" : "") + (a.getMonth() + 1) + ", ") + hhmm(ms);
  }

  /*
   * view(state, now) → what to draw, or null. { tone: "red" | "yellow" | "ok" | "grey", title, place, since,
   * source, lines: [{ cls, text }] }. The shelter line is always first for a declared alert.
   */
  // «25 хв», «1 год 05 хв» since the alert began (alerts.in.ua started_at)
  function lasting(since, now) {
    if (!since || !isFinite(since) || now < since) return "";
    var m = Math.floor((now - since) / 60000); if (m < 1) return "щойно";
    var h = Math.floor(m / 60); m = m % 60;
    return h ? h + " год " + (m < 10 ? "0" : "") + m + " хв" : m + " хв";
  }
  function raionShort(r) { return r ? String(r).replace(/ район$/, " р-н") : ""; }
  function view(st, now) {
    if (!isObj(st)) return null;
    if (st.on && st.level !== "yellow") {
      var lines = [{ cls: "shelter", text: SHELTER }];
      if (st.reasons && st.reasons.length) lines.push({ cls: "why", text: "Причина: " + st.reasons.join(", ") });
      var dur = lasting(st.since, now);
      if (dur || st.raion) lines.push({ cls: "when", text: [raionShort(st.raion), dur ? "триває " + dur : ""].filter(Boolean).join(" · ") });
      if (st.unavailable) lines.push({ cls: "stale", text: "Дані не оновлюються · сигнал не скасовано" });
      else if (st.awaiting) lines.push({ cls: "stale", text: "Чекаємо на офіційний відбій" });
      return { tone: "red", title: KIND[st.type] || KIND.air_raid, place: st.place || "", since: st.since ? began(st.since, now) : "",
        source: st.src === "ain" ? "Дані: alerts.in.ua" : "", lines: lines };
    }
    if (st.endedAt && now - st.endedAt < ENDED_MS) {
      return { tone: "ok", title: "Відбій тривоги", place: st.endedPlace || "", since: "", source: "Офіційний відбій · alerts.in.ua", lines: [] };
    }
    if (st.warn) {
      var wr = st.warn.reasons && st.warn.reasons.length ? " · " + st.warn.reasons.join(", ") : "";
      var wl = [{ cls: "why", text: "Попередня загроза, тривогу не оголошено" + wr }];
      var wd = lasting(st.warn.since, now);
      if (wd || st.warn.raion) wl.push({ cls: "when", text: [raionShort(st.warn.raion), wd ? "триває " + wd : ""].filter(Boolean).join(" · ") });
      if (st.unavailable) wl.push({ cls: "stale", text: "Дані не оновлюються" });
      return { tone: "yellow", title: "Попередження · жовтий рівень", place: st.warn.place || "", since: st.warn.since ? began(st.warn.since, now) : "", source: "Дані: alerts.in.ua", lines: wl };
    }
    if (st.unavailable) {
      return { tone: "grey", title: "Дані про тривоги недоступні", place: "Стежте за офіційними сповіщеннями", since: "", source: "", lines: [] };
    }
    return null;
  }

  return { next: next, restore: restore, view: view, heldParam: heldParam, began: began, KIND: KIND, THREAT: THREAT, SHELTER: SHELTER, ENDED_MS: ENDED_MS };
});
