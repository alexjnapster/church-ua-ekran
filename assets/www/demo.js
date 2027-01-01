/* Demo data: what a paired church sees, so a manager can try the app before pairing (and for screenshots).
   Song words here are written for this demo (Psalm paraphrases), not taken from a hymnal. */
window.DEMO = (function () {
  // ?long=1 makes every name and title much longer, so the layout check can prove nothing clips or overlaps
  var LONG = /[?&]long=1/.test(location.search), KEYS = { title: 1, name: 1, location: 1, subtitle: 1, room: 1, last_name: 1, prompt: 1, body: 1 };
  function grow(o) {
    if (!o || typeof o !== "object") return o;
    for (var k in o) {
      var v = o[k];
      if (typeof v === "string" && KEYS[k] && v.length < 160) o[k] = v + (k === "body" ? "\nЩе один довгий пункт, щоб перевірити перенесення рядків" : k === "name" || k === "last_name" ? "-Найдовшепрізвищенко" : " та ще дуже довга назва для перевірки");
      else if (v && typeof v === "object") grow(v);
    }
    return o;
  }
  function stress(fn) { return function () { var r = fn.apply(this, arguments); return LONG ? grow(r) : r; }; }
  function iso(ms) { return new Date(ms).toISOString(); }
  function at(t, days, h, m) { var d = new Date(t + days * 86400000); d.setHours(h, m || 0, 0, 0); return d.getTime(); }
  function feed(t, phase) {
    var start = phase === "final" ? t + 4 * 60000 + 21000 : phase === "before" ? t + 12 * 60000 + 34000 : phase === "during" ? t - 27 * 60000 : phase === "supper" ? t - 55 * 60000 : phase === "offering" ? t - 69 * 60000 : phase === "after" ? t - 100 * 60000 : at(t, (7 - new Date(t).getDay()) % 7 || 7, 10, 0);
    return {
      v: 1, generated_at: iso(t),
      screen: { name: "Головний зал", room: "Головний зал · вул. Січеславська, 12", tiles: ["order_of_service", "next_week", "events", "announcements", "urgent", "verse", "giving", "birthdays", "prayers", "newcomer"], black: false, tv_size_in: 65, farthest_row_m: 14, night_sleep: { enabled: true, from: "23:00", to: "06:00" }, look: { kiosk: { ts: iso(t) } } },
      congregation: { name: "Церква Христова · Дніпро", slug: "dnipro", logo_url: null, accent_color: (/[?&]accent=([0-9a-f]{6})/i.exec(location.search) || [0, "7c9cff"])[1].replace(/^/, "#"), language: "uk", timezone: "Europe/Kyiv" },
      order_of_service: {
        title: "Недільне служіння", starts_at: iso(start), is_live: phase === "during" || phase === "supper" || phase === "offering", communion: true,
        items: [
          { kind: "welcome", title: "Привітання", subtitle: "Брат Олександр", reference: null, duration_seconds: 300 },
          { kind: "song", title: "Господь — мій Пастир", subtitle: "Пісня № 23", reference: null, duration_seconds: 420 },
          { kind: "prayer", title: "Молитва", subtitle: null, reference: null, duration_seconds: 300 },
          { kind: "scripture", title: "Читання Писання", subtitle: null, reference: "Ісаї 41:10", duration_seconds: 300 },
          { kind: "sermon", title: "Не бійся, бо Я з тобою", subtitle: "Проповідь · брат Віктор", reference: "Ісаї 41:10", duration_seconds: 1800 },
          { kind: "communion", title: "Вечеря Господня", subtitle: null, reference: "1 Коринтян 11:23–26", duration_seconds: 900 },
          { kind: "offering", title: "Пожертва", subtitle: null, reference: null, duration_seconds: 300 },
          { kind: "song", title: "Світло над містом", subtitle: "Пісня № 112", reference: null, duration_seconds: 360 },
          { kind: "announcement", title: "Оголошення", subtitle: null, reference: null, duration_seconds: 300 },
          { kind: "benediction", title: "Заключна молитва", subtitle: null, reference: null, duration_seconds: 120 }
        ]
      },
      next_week: {
        from: iso(t), to: iso(t + 7 * 86400000),
        services: [
          { weekday: 0, start_time: "10:00:00", end_time: "12:00:00", title: "Недільне служіння", kind: "service", language: "uk" },
          { weekday: 0, start_time: "17:00:00", end_time: null, title: "Молодіжна зустріч", kind: "youth", language: "uk" },
          { weekday: 3, start_time: "18:30:00", end_time: null, title: "Вивчення Біблії", kind: "study", language: "uk" },
          { weekday: 5, start_time: "19:00:00", end_time: null, title: "Молитовне служіння", kind: "prayer", language: "uk" }
        ],
        events: [{ title: "Вечір співу", starts_at: iso(at(t, 4, 18, 0)), ends_at: null, location: "Головний зал", category: "singing", cover_image_url: null }]
      },
      events: [
        { title: "Вечір співу", starts_at: iso(at(t, 4, 18, 0)), ends_at: null, location: "Головний зал", category: "singing", cover_image_url: null },
        { title: "Сімейний вечір з чаєм", starts_at: iso(at(t, 6, 16, 30)), ends_at: null, location: "Їдальня, 1 поверх", category: "family", cover_image_url: null },
        { title: "Молодіжний табір «Світло»", starts_at: iso(at(t, 11, 9, 0)), ends_at: null, location: "Новомосковськ", category: "camp", cover_image_url: null }
      ],
      announcements: [
        { title: "Збираємо теплі речі для переселенців", excerpt: "Ковдри, шкарпетки, термоси — приносьте до кімнати 3 до кінця місяця. Дякуємо за вашу щедрість!", published_at: iso(t - 86400000), cover_image_url: null }
      ],
      urgent: null,
      birthdays: [
        { first_name: "Марія", last_initial: "К", day: 14, month: 12, days_until: 0, is_today: true },
        { first_name: "Андрій", last_initial: "П", day: 16, month: 12, days_until: 2, is_today: false },
        { first_name: "Олена", last_initial: "С", day: 19, month: 12, days_until: 5, is_today: false }
      ],
      prayers: [
        { key: "p1", title: "За наших захисників", body: "Молимося за силу, захист і повернення додому кожного з наших братів." },
        { key: "p2", title: "За родину Ковальчуків", body: "Про одужання бабусі Галини після операції." }
      ],
      verse: { reference: "Псалом 23:1", text: "Господь — то мій Пастир, тому в недостатку не буду", source: "manager" },
      giving: {
        subtitle: "Ваша пожертва допомагає служінню, гуманітарній допомозі та ремонту залу.", button_label: "Підтримати служіння", url: "/c/dnipro",
        campaigns: [
          { title: "Генератор для укриття", goal_amount: 60000, current_amount: 41250, end_date: "2026-12-31" },
          { title: "Подарунки для дітей на Новий рік", goal_amount: 25000, current_amount: 21800, end_date: "2026-12-24" }
        ]
      },
      newcomer: { address: "вул. Січеславська, 12", city: "Дніпро", what_to_bring: "Біблію, якщо маєте", expect: "Пісні, молитва, проповідь — близько 1,5 год", parking: "Безкоштовна у дворі", children: "Дитяча кімната під час проповіді", dress: "Як вам зручно" },
      items: [{ key: "i1", kind: "volunteer", payload: { title: "Помічники на вечір співу", needed: 4 }, ends_at: iso(t + 5 * 86400000) }].concat(/[?&]item=word/.test(location.search) ? [{ key: "i2", kind: "scripture", payload: { reference: "Ісаї 41:10" }, ends_at: null }] : /[?&]item=song/.test(location.search) ? [{ key: "i3", kind: "song", payload: { song_id: "s23", title: "Господь — мій Пастир" }, ends_at: null }] : /[?&]item=title/.test(location.search) ? [{ key: "i4", kind: "song", payload: { song_id: "none", title: "Великий Бог, коли на світ дивлюся я" }, ends_at: null }] : []).slice(/[?&]item=/.test(location.search) ? 1 : 0),
      polls: null
    };
  }
  var LYR = "Куплет 1\nГосподь — мій Пастир, я не буду\nні в чому мати недостач,\nНа пасовиськах Він мене\nведе до тихої води.\n\nПриспів\nІ навіть в долині смертній\nне злякаюся я зла,\nБо Ти зі мною, мій Боже,\nТвоя рука мене веде.\n\nКуплет 2\nДуші моїй дає спокій,\nпровадить стежкою правди,\nЗаради імені Свого\nне залишає ні на мить.\n\nКуплет 3\nДобро і милість будуть йти\nза мною всі мої дні,\nІ в домі Господа я жити\nбуду довгі-довгі дні.";
  // KIOSK-SERVICE-01 demo (?svc=1): the same answers as /api/public/v1/screen-service
  var SVD = { mode: null, i: 0, sub: 0 }, SVI = [["song", "Господь — мій Пастир", null, 7], ["prayer", null, null, 0], ["scripture", null, "Ісаї 41:10", 0], ["song", "Світло над містом", null, 5], ["sermon", null, null, 0], ["communion", null, null, 0], ["announcement", null, null, 0], ["song", "Бог — притулок наш", null, 2]];
  if (/svcat=(\d)/.test(location.search)) { SVD.mode = "live"; SVD.i = +RegExp.$1; }
  function service(c) {
    var moved, reason, n = SVI[SVD.i][3];
    if (c) {
      moved = true;
      if (c.type === "item") { SVD.i = +String(c.id).slice(2); SVD.sub = c.sub || 0; SVD.mode = "live"; }
      else if (c.type === "mode") SVD.mode = c.mode;
      else if (c.from.index !== SVD.i || c.from.sub !== SVD.sub) { moved = false; reason = "moved"; }
      else if (SVD.sub + c.delta >= 0 && SVD.sub + c.delta < n) SVD.sub += c.delta;
      else if (!SVI[SVD.i + c.delta]) { moved = false; reason = "edge"; }
      else { SVD.i += c.delta; SVD.sub = c.delta < 0 ? Math.max(0, SVI[SVD.i][3] - 1) : 0; }
    }
    return { ok: true, allowed: true, shown: true, moved: moved, reason: reason, service: { title: "Недільне служіння", starts_at: null, mode: SVD.mode, place: SVD.mode ? { index: SVD.i, sub: SVD.sub } : null, items: SVI.map(function (x, k) { return { id: "sv" + k, kind: x[0], title: x[1], reference: x[2], n: x[3] }; }) } };
  }
  function live(kind) {
    if (kind === "song") return { rev: "d1", kind: "song", mode: "live", title: "Господь — мій Пастир", reference: null, lyrics: LYR, sub_index: 1, verse_plan: null, body: null, poll: null };
    if (kind === "scripture") return { rev: "d2", kind: "scripture", mode: "live", title: null, reference: "Ісаї 41:10", lyrics: null, sub_index: 0, verse_plan: null, body: null, poll: null };
    if (kind === "poll") { var r = { rev: "d3", kind: "poll", mode: "live", title: null, reference: null, lyrics: null, sub_index: 0, verse_plan: null, body: null,
      poll: { kind: "poll", status: "open", audience: /pollmem=1/.test(location.search) ? "members" : "anyone", title: "Яку тему обрати для молодіжного табору?", code: "K7M2QX", ends_at: new Date(Date.now() + 300000).toISOString(), total: 47, options: /poll5=1/.test(location.search) ? [{ label: "Віра в часи випробувань і як залишатися вірними, коли важко", count: 31 }, { label: "Дружба і служіння", count: 22 }, { label: "Молитва, що змінює", count: 18 }, { label: "Сім'я та дім за Писанням", count: 9 }, { label: "Добра звістка для друзів і сусідів", count: 6 }] : [{ label: "Віра в часи випробувань", count: 21 }, { label: "Дружба і служіння", count: 14 }, { label: "Молитва, що змінює", count: 12 }], questions: [] } };
      if (/poll5=1/.test(location.search)) r.poll.total = 86;
      if (/pollend=1/.test(location.search)) { r.poll.status = "closed"; }
      if (/pollq=1/.test(location.search)) { r.poll.kind = "questions"; r.poll.title = "Запитання до вивчення"; r.poll.questions = [{ text: "Як молитися, коли немає слів?", votes: 12 }, { text: "Що означає «носити тягарі одне одного» сьогодні?", votes: 7 }, { text: "Як читати Біблію з дітьми щодня?", votes: 4 }]; }
      return r; }
    if (kind === "silence") return { rev: "d4", kind: "silence", mode: "live", title: "Хвилина тиші", reference: null, lyrics: null, sub_index: 0, verse_plan: null, body: null, poll: null };
    // ?live=deck: a «Презентація» slide, a finished picture; &deck=43 for a 4:3 one, &deck=gone for one that cannot be fetched
    if (kind === "deck") {
      var four = /deck=43/.test(location.search), w = four ? 1440 : 1920;
      var pic = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="1080" viewBox="0 0 ' + w + ' 1080"><rect width="100%" height="100%" fill="#1d2a52"/><rect x="24" y="24" width="' + (w - 48) + '" height="1032" fill="none" stroke="#f7e2ae" stroke-width="8"/><text x="50%" y="500" text-anchor="middle" font-family="sans-serif" font-size="104" font-weight="700" fill="#fff">Надія, що не засоромить</text><text x="50%" y="660" text-anchor="middle" font-family="sans-serif" font-size="56" fill="#c9d2ee">Римлян 5:1–5</text></svg>');
      if (/deck=gone/.test(location.search)) pic = "data:image/png;base64,AAAA";
      return { rev: "d6", kind: "slide", item_kind: "presentation", mode: "live", title: "Надія, що не засоромить", reference: null, lyrics: null, sub_index: 2, verse_plan: null, body: "Римлян 5:1–5", poll: null, image: pic, count: 12, deck: [pic] };
    }
    if (kind === "logo") return { rev: "d5", kind: "slide", mode: "logo", title: null, reference: null, lyrics: null, sub_index: 0, verse_plan: null, body: null, poll: null };
    return null;
  }
  function S(id, title, secs, author) { return { id: id, title: title, author: author || null, credit_line: author ? null : "Демо-текст", key: null, language: "uk", rights_state: "public_domain", lyrics_allowed: true, sections: secs, sung_order: [] }; }
  var songs = {
    s23: S("s23", "Господь — мій Пастир", [
      { label: "Куплет 1", is_chorus: false, lines: ["Господь — мій Пастир, я не буду", "ні в чому мати недостач,", "На пасовиськах Він мене", "веде до тихої води."] },
      { label: "Приспів", is_chorus: true, lines: ["І навіть в долині смертній", "не злякаюся я зла,", "Бо Ти зі мною, мій Боже,", "Твоя рука мене веде."] },
      { label: "Куплет 2", is_chorus: false, lines: ["Душі моїй дає спокій,", "провадить стежкою правди,", "Заради імені Свого", "не залишає ні на мить."] },
      { label: "Куплет 3", is_chorus: false, lines: ["Добро і милість будуть йти", "за мною всі мої дні,", "І в домі Господа я жити", "буду довгі-довгі дні."] }
    ]),
    s112: S("s112", "Світло над містом", [
      { label: "Куплет 1", is_chorus: false, lines: ["Коли над містом ніч і тиша,", "коли не видно ліхтарів,", "Твоє ім'я — як світло в вікнах,", "що серце знову обігрів."] },
      { label: "Приспів", is_chorus: true, lines: ["Ти — світло світу, Ти — надія,", "Ти — хліб, що втомлених живить,", "В Тобі спочине кожна мрія,", "з Тобою можна все пройти."] },
      { label: "Куплет 2", is_chorus: false, lines: ["Коли тривога будить ночі", "і вже не вистачає сил,", "Ти поруч — і спокійні очі,", "і мир, що Ти нам залишив."] }
    ]),
    s46: S("s46", "Бог — притулок наш", [
      { label: "Куплет 1", is_chorus: false, lines: ["Бог — притулок наш і сила,", "в бідах поміч Він швидка,", "Не боїмось, хоч би й земля", "здригнулась аж до дна."] },
      { label: "Приспів", is_chorus: true, lines: ["Зупиніться й знайте:", "Він — наш Бог навік,", "Господь Саваот із нами,", "наш притулок, наш захист."] }
    ]),
    s100: S("s100", "Співайте Господу", [
      { label: "Куплет 1", is_chorus: false, lines: ["Співайте Господу, вся земле,", "служіть із радістю Йому,", "Ідіть до Нього з співом щирим,", "хваліть святе ім'я Його."] },
      { label: "Куплет 2", is_chorus: false, lines: ["Бо добрий Він, і милість вічна,", "і вірність з роду і до роду,", "Він нас створив, Його ми люди,", "і вівці пасовиська Його."] }
    ])
  };
  var list = [["s1", 1, "Свят, свят, свят"], ["s7", 7, "Великий Бог"], ["s23", 23, "Господь — мій Пастир"], ["s46", 46, "Бог — притулок наш"], ["s58", 58, "Хвала Тобі, Христе"], ["s77", 77, "Як добре дякувати Богу"], ["s100", 100, "Співайте Господу"], ["s103", 103, "Благослови, душе, Господа"], ["s112", 112, "Світло над містом"], ["s121", 121, "Звідки прийде поміч"], ["s145", 145, "Буду славити Тебе"], ["s150", 150, "Хай усе, що дихає"]];
  list.forEach(function (x) { if (!songs[x[0]]) songs[x[0]] = S(x[0], x[2], [{ label: "Куплет 1", is_chorus: false, lines: ["Демо-пісня " + x[1] + ".", "Справжні тексти з'являться,", "щойно екран під'єднано", "до Church UA."] }]); });
  var today = new Date(); var tk = today.getFullYear() + "-" + ("0" + (today.getMonth() + 1)).slice(-2) + "-" + ("0" + today.getDate()).slice(-2);
  return {
    feed: stress(feed), service: service, live: live, songs: songs,
    songsIndex: {
      songbooks: [
        { id: "b1", title: "Пісні Христові", source: "global", is_published: true, number_mode: "rank", songs: list.map(function (x) { return { id: x[0], number: x[1], title: x[2] }; }) },
        { id: "b2", title: "Молодіжний збірник", source: "own", is_published: true, number_mode: "explicit", songs: [{ id: "s112", number: 1, title: "Світло над містом" }, { id: "s46", number: 2, title: "Бог — притулок наш" }] }
      ],
      sets: [{ id: "set1", title: "Неділя", scheduled_date: tk, items: [{ song_id: "s23", position: 0, key: "G", verse_plan: null }, { song_id: "s112", position: 1, key: "D", verse_plan: null }, { song_id: "s100", position: 2, key: "C", verse_plan: [1, 2] }] }, { id: "set2", title: "Причастя", scheduled_date: null, items: [{ song_id: "s46", position: 0, key: "", verse_plan: null }, { song_id: "s23", position: 1, key: "", verse_plan: null }] }]
    },
    // Church UA → get_screen_extras, for the demo: ex=quiz|question|reveal|top|pres|live|soon|lobby
    extras: stress(function (t, Q) {
      var ex = Q.ex || "", d = new Date(t), iso = function (ms) { return new Date(ms).toISOString(); };
      function cel(k, off, first, ln, w) { var x = new Date(t + off * 86400000); return { kind: k, first_name: first, last_name: ln, last_initial: ln.charAt(0), photo: null, with_name: w || null, day: x.getDate(), month: x.getMonth() + 1, days_until: off, is_today: off === 0 }; }
      var out = { v: 1, generated_at: iso(t), stream: null, presentation: null, quiz: null,
        place: { address: "вул. Січеславська, 12, м. Дніпро", region: "Дніпропетровська область", lat: 48.4647, lng: 35.0462 }, celebrations: (Q.ex === "week" ? [] : [cel("birthday", 0, "Олена", "Коваленко")]).concat([cel("baptism", 2, "Андрій", "Мельник"), cel("wedding", 4, "Сергій", "Петренко", "Ірина"), cel("birthday", 6, "Марія", "Савчук")]) };
      if (ex === "live" || ex === "lobby") out.stream = { video_id: "M7lc1UVf-VE", title: "Недільне служіння", status: ex === "live" ? "live" : "completed", starts_at: iso(t - 1800000) };
      if (ex === "soon") out.stream = { video_id: "M7lc1UVf-VE", title: "Недільне служіння", status: "upcoming", starts_at: iso(t + 40 * 60000) };
      if (ex === "pres") out.presentation = { id: "p1", title: "Проповідь · Добрий Пастир", index: 1, count: 6, slides: [
        { title: "Він веде мене", body: "Пастир знає кожну вівцю на ім'я\nВін іде попереду, а не жене ззаду\nЙого голос ми впізнаємо в Писанні", image_url: null }, { title: "Іван 10:14", body: "", image_url: null }] };
      // pm=…: slides whose text was moved in the Church UA editor
      if (ex === "pres" && Q.pm) {
        var PM = { top: [null, { title: { x: -10, y: -12 }, body: { x: 0, y: 5 } }], edge: [null, { title: { x: 90, y: -90 }, body: { x: -90, y: 90 } }], left: ["default", { title: { x: 4, y: -6 }, body: { x: 20, y: 8 } }], verse: ["verse", { body: { x: 8, y: 6 } }], img: ["default", { title: { x: -12, y: -14 } }], side: ["image-right", { title: { x: 3, y: -10 } }], process: ["process", { title: { x: -14, y: -4 } }], zero: [null, { title: { x: 0, y: 0 } }] }[Q.pm];
        var ps = out.presentation.slides[0]; ps.kind = "text"; ps.settings = { layout: PM[0] || undefined, move: PM[1], align: Q.pm === "left" ? "left" : undefined, textSize: Q.pm === "img" ? "xl" : undefined, theme: Q.pmth, background: Q.pmbg };
        if (Q.pm === "img" || Q.pm === "side") ps.image_url = "icon.png"; if (Q.pm === "verse") { ps.title = "Івана 10:11"; ps.body = "Я — Добрий Пастир!"; }
        if (Q.pmlong) ps.body = new Array(9).join(ps.body + "\n");
      }
      if (ex === "quiz" || ex === "question" || ex === "reveal" || ex === "top" || ex === "end") {
        var st = ex === "quiz" ? "lobby" : ex === "top" ? "leaderboard" : ex;
        out.quiz = { id: "q1", title: "Притчі Ісуса", pin: "482915", state: st, audience: "anyone", index: 2, count: 8, players: 23, answered: st === "question" ? 17 : 23, right: st === "question" ? null : 15, seconds: 20, started_at: iso(t - 6000),
          hot: st === "leaderboard" ? { name: "Тимофій", streak: 4 } : null,
          question: { prompt: "Скільки овець лишив пастир, щоб шукати одну загублену?", verse_ref: "Луки 15:4", choices: ["Десять", "Дев'яносто дев'ять", "Сорок", "Сто"], correct: st === "question" ? null : [1] },
          top: [{ name: "Тимофій", score: 2840, streak: 4 }, { name: "Ганна", score: 2610, streak: 1 }, { name: "Давид", score: 2300, streak: 3 }, { name: "Ольга", score: 1980, streak: 0 }, { name: "Петро", score: 1720, streak: 2 }] };
        if (ex === "end") out.quiz.state = "ended";
      }
      return out;
    }),
    // the church's reading plan (Church UA → screen-reading), for the demo
    reading: function (today) {
      return { at: Date.now(), reading: { group: "Читаємо Євангеліє разом", plan: "Євангеліє від Івана", days_total: 21, days: [{ date: today, day: 3, title: null, refs: [{ label: "Івана 3:16–21", book: "JHN", chapter: 3, from: 16, to: 21 }] }] } };
    },
    // a few verses in the Ohienko text, as Church UA bundles them for its offline verse of the day
    bible: function (r) {
      var V = {
        "JHN:3:16": "Так бо Бог полюбив світ, що дав Сина Свого Однородженого, щоб кожен, хто вірує в Нього, не згинув, але мав життя вічне.",
        "MAT:11:28": "Прийдіть до Мене, усі струджені та обтяжені, і Я вас заспокою!",
        "PRO:3:5": "Надійся на Господа всім своїм серцем, а на розум свій не покладайся!",
        "PHP:4:6": "Ні про що не турбуйтесь, а в усьому нехай виявляються Богові ваші бажання молитвою й проханням з подякою.",
        "1JN:4:19": "Ми любимо Його, бо Він перше нас полюбив.",
        "ISA:41:10": "Не бійся, з тобою бо Я, і не озирайсь, бо Я Бог твій! Зміцню Я тебе, і тобі поможу, і правицею правди Своєї тебе Я підтримаю."
      };
      var out = [];
      for (var v = r.from; v <= (r.to || r.from); v++) { var t = V[r.book + ":" + r.chapter + ":" + v]; if (t) out.push([v, t]); }
      return out.length ? out : null;
    }
  };
})();
