/* Turns recognised Ukrainian speech into a command for the hall screen: a Bible passage, a verse step or a song.
   Pure functions, no DOM: used by the phone test page and by `node voice/match.test.js`. */
(function (root) {
  'use strict';
  function norm(s) {
    return String(s).toLowerCase().replace(/[’ʼ'`"«»]/g, '').replace(/ё/g, 'е').replace(/[^0-9a-zа-щъыьэюяєіїґ]+/g, ' ').trim();
  }
  // Number words, cardinal and ordinal, by stem: «двадцять третьому» → 23.
  var ORD = '(ий|а|е|у|ого|ому|ім|ій|им|ої|і)?';
  var NUMS = [[1, 'один|одна|одне|перш'], [2, 'два|дві|друг'], [3, 'три|трет|треть'], [4, 'чотири|четверт'],
    [5, 'пять|пят'], [6, 'шість|шост'], [7, 'сім|сьом'], [8, 'вісім|восьм'], [9, 'девять|девят'], [10, 'десять|десят'],
    [11, 'одинадцять|одинадцят'], [12, 'дванадцять|дванадцят'], [13, 'тринадцять|тринадцят'], [14, 'чотирнадцять|чотирнадцят'],
    [15, 'пятнадцять|пятнадцят'], [16, 'шістнадцять|шістнадцят'], [17, 'сімнадцять|сімнадцят'], [18, 'вісімнадцять|вісімнадцят'],
    [19, 'девятнадцять|девятнадцят'], [20, 'двадцять|двадцят'], [30, 'тридцять|тридцят'], [40, 'сорок|сороков'],
    [50, 'пятдесят|пятдесят'], [60, 'шістдесят|шістдесят'], [70, 'сімдесят|сімдесят'], [80, 'вісімдесят|вісімдесят'],
    [90, 'девяносто|девяност'], [100, 'сто|сот']].map(function (n) {
      return [n[0], new RegExp('^(' + n[1] + ')' + ORD + '$')];
    });
  var VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  var RU = ('один|одна|перв(ый|ая|ое|ой|ом|ого) два|две|втор(ой|ая|ое|ом|ого) три|трет(ий|ья|ье|ьем|ьего|ьей) четыре|четверт(ый|ая|ое|ой|ом|ого) ' +
    'пять|пят(ый|ая|ое|ой|ом|ого) шесть|шест(ой|ая|ое|ом|ого) семь|седьм(ой|ая|ое|ом|ого) восемь|восьм(ой|ая|ое|ом|ого) ' +
    'девять|девят(ый|ая|ое|ой|ом|ого) десять|десят(ый|ая|ое|ой|ом|ого)').split(' ');
  ['одиннадцат', 'двенадцат', 'тринадцат', 'четырнадцат', 'пятнадцат', 'шестнадцат', 'семнадцат', 'восемнадцат', 'девятнадцат', 'двадцат', 'тридцат']
    .forEach(function (stem) { RU.push(stem + '(ь|ый|ая|ое|ой|ом|ого)'); });
  RU = RU.concat(['сорок|сороков(ой|ая|ое|ом|ого)', 'пятьдесят|пятидесят(ый|ая|ое|ом|ого)', 'шестьдесят|шестидесят(ый|ая|ое|ом|ого)',
    'семьдесят|семидесят(ый|ая|ое|ом|ого)', 'восемьдесят|восьмидесят(ый|ая|ое|ом|ого)', 'девяносто|девяност(ый|ая|ое|ом|ого)', 'сто|сот(ый|ая|ое|ом|ого)']);
  var EN = ('one|first two|second three|third four|fourth five|fifth six|sixth seven|seventh eight|eighth nine|ninth ten|tenth eleven|eleventh ' +
    'twelve|twelfth thirteen|thirteenth fourteen|fourteenth fifteen|fifteenth sixteen|sixteenth seventeen|seventeenth eighteen|eighteenth ' +
    'nineteen|nineteenth twenty|twentieth thirty|thirtieth forty|fortieth fifty|fiftieth sixty|sixtieth seventy|seventieth eighty|eightieth ' +
    'ninety|ninetieth hundred|hundredth').split(' ');
  [RU, EN].forEach(function (list) {
    list.forEach(function (words, i) { NUMS.push([VALUES[i], new RegExp('^(' + words + ')$')]); });
  });
  function wordNum(w) {
    if (/^\d+$/.test(w)) return +w;
    for (var i = 0; i < NUMS.length; i++) if (NUMS[i][1].test(w)) return NUMS[i][0];
    return null;
  }
  // Tokens with number words joined: «сто двадцять три» → 123, «три шістнадцять» stays 3, 16.
  function tokens(text) {
    var out = [], ws = norm(text).split(' ').filter(Boolean), open = 0; // open: the largest part still addable
    ws.forEach(function (w) {
      var t3 = /^т(\d+)$/.exec(w); // «три шістнадцять» heard as «Т16»
      if (t3) { out.push(3, +t3[1]); open = 0; return; }
      var n = wordNum(w);
      if (n === null) { out.push(w); open = 0; return; }
      if (w === 'hundred' && typeof out[out.length - 1] === 'number' && out[out.length - 1] < 10) { out[out.length - 1] *= 100; open = 100; return; }
      if (open && n < open && !/^\d+$/.test(w)) out[out.length - 1] += n;
      else out.push(n);
      open = /^\d+$/.test(w) ? 0 : n >= 100 ? 100 : n >= 20 && n % 10 === 0 ? 10 : 0;
    });
    return out;
  }
  function distance(a, b) {
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function like(a, b) { return 1 - distance(a, b) / Math.max(a.length, b.length, 1); }

  var FILLER = /^(chapter|verses?|the|book|of|gospel|epistle|letter|to|and|from|глав[аеуы]|стих[а-я]*|от|по|открой(те)?|читаем|послание|книга|евангелие|розділ\w*|глав[аиіу]|вірш[а-я]*|з|із|по|та|і|й|відкрий(те)?|читаємо|прочитаємо|послання|книг[аиу]|пророка|апостола|святого|євангелі[єяї]|від|до)$/;
  // Book whose name ends right before the first chapter number; a number before the name is its ordinal (1 Коринтян).
  function findBook(toks, B) {
    var best = null;
    for (var i = 0; i < toks.length; i++) {
      var ord = null, j = i;
      if (typeof toks[j] === 'number' && toks[j] <= 3) { ord = toks[j]; j++; }
      var name = '';
      for (var k = j; k < toks.length && k < j + 5; k++) {
        if (typeof toks[k] === 'number') break;
        if (!FILLER.test(toks[k]) || /^пісн/.test(toks[k])) name += toks[k];
        if (!name) continue;
        var key = (ord || '') + name.replace(/ам$/, ''); // «Римлянам», «Галатам»
        for (var alias in B.names) {
          if (/^\d/.test(alias) !== !!ord) continue;
          // Short names must match exactly, longer ones may carry one recognition mistake or two.
          var s = key === alias || (ord || '') + name === alias ? 1 : (name.length >= 5 ? like(key, alias) : 0);
          var score = s + name.length / 1000;
          if (s >= 0.8 && (!best || score > best.score)) best = { score: score, code: B.names[alias], start: i, end: k + 1 };
        }
      }
    }
    return best;
  }

  function parseVerse(text, B, counts) {
    var toks = tokens(text), book = findBook(toks, B);
    if (!book) return null;
    return passage(book.code, toks.slice(book.end).filter(function (t) { return typeof t === 'number'; }), B, counts);
  }
  // Book and the numbers heard after it → a passage that exists, or null.
  function passage(code, nums, B, counts) {
    nums = nums.slice();
    var info = B.books.filter(function (b) { return b[0] === code; })[0];
    if (info[2] === 1 && nums.length === 1) nums.unshift(1);
    // «John 316» is heard as one number: three sixteen, when the book has no such chapter.
    if (nums[0] > info[2] && nums[0] > 100 && nums[0] % 100) nums = [Math.floor(nums[0] / 100), nums[0] % 100];
    var ch = nums[0], v = nums[1] || null;
    if (!ch || ch > info[2]) return null;
    var max = counts && counts[code] && counts[code][ch - 1];
    if (v && max && v > max) return null;
    var to = nums[2] > v && !(max && nums[2] > max) ? nums[2] : null;
    return { type: 'verse', book: code, chapter: ch, verse: v, to: to,
      label: info[1] + ' ' + ch + (v ? ':' + v + (to ? '–' + to : '') : '') };
  }

  function parseStep(text) {
    var t = norm(text);
    if (/^(наступний|наступна|далі|дальше|следующий|следующая|дальше|next)( вірш| куплет| слайд| стих| verse| slide)?$/.test(t)) return { type: 'next' };
    if (/^(попередній|попередня|назад|предыдущий|предыдущая|previous|back)( вірш| куплет| слайд| стих| verse| slide)?$/.test(t)) return { type: 'prev' };
    return null;
  }

  // Somebody began to sing: are these the first words of a song? `open` is how the song begins (its first lines).
  // Singing comes in pieces and with mistakes, so words are counted in order rather than line by line: the beginning
  // must be among the first words heard, and four of the song's first words (or all of a shorter opening) must be there.
  // 0: no. Otherwise the more words fit, the higher; 5 and more is a clear match.
  function openingScore(text, open) {
    var heard = readWords(text).slice(0, 14), want = readWords(open).slice(0, 9);
    if (heard.length < 3 || want.length < 3) return 0;
    var n = inOrder(want, heard);
    var first = n === 3 && inOrder(want.slice(0, 3), heard.slice(0, 4)) === 3;
    if ((n < Math.min(4, want.length) && !first) || n < heard.length * 0.4 || !inOrder(want.slice(0, 3), heard.slice(0, 3))) return 0;
    return n + n / heard.length;
  }

  // A spoken phrase that moves what is on the screen. The whole phrase must be the command: the same words inside a
  // sentence are only talk. `hold` (the microphone is held, so it is surely a command) also takes the bare words.
  var PRE = '^(?:(?:а|і|и|ну|так|тепер|теперь|давайте|давай|будь ласка|прошу|пожалуйста|брати|сестри|друзі|покажи|покажіть|увімкни|включи|гортай|перегорни|перейдемо|переходимо|перейдіть|до|на|lets|go to|show|now|please) )*';
  var UNIT = '(?:куплет|куплета|куплету|вірш|вірша|віршу|слайд|слайда|слайду|стих|стиха|verse|slide)';
  var SONGW = '(?:пісню|пісня|пісні|песню|песня|song|hymn)';
  var PHRASES = [
    ['nextsong', '(?:наступну|наступна|наступної|следующую|следующая|next) ' + SONGW],
    ['prevsong', '(?:попередню|попередня|предыдущую|предыдущая|previous) ' + SONGW],
    ['next', '(?:наступний|наступна|наступне|наступного|наступному|следующий|next) ' + UNIT + '|' + UNIT + ' далі|(?:далі|дальше) ' + UNIT, 'далі|дальше|next|наступний|следующий'],
    ['prev', '(?:попередній|предыдущий|previous) ' + UNIT + '|' + UNIT + ' назад|назад ' + UNIT + '|(?:повернись|поверніться|повернімося|вернись|вернемся|go) (?:назад|back)(?: ' + UNIT + ')?', 'назад|back|previous|попередній'],
    ['again', '(?:ще|еще) (?:раз|разок|разочок|один раз)(?: ' + UNIT + ')?|один раз ще|повторимо(?: ' + UNIT + ')?|повторим(?: ' + UNIT + ')?|one more time|once more', 'again|повторити'],
    ['restart', '(?:з|с) (?:самого )?(?:початку|начала)|спочатку|сначала|from the (?:beginning|start|top)'],
    ['chorus', '(?:на )?(?:приспів|припев|chorus)'],
    ['quit', '(?:стоп слухати|перестань слухати|stop listening|перестань слушать)'],
    ['stop', '(?:стоп|зупинись|не гортай|stop|стой)(?: гортати)?']
  ].map(function (p) { return [p[0], new RegExp(PRE + '(?:' + p[1] + ')$'), p[2] ? new RegExp(PRE + '(?:' + p[2] + ')$') : null]; });
  var OPEN = new RegExp(PRE + '(?:(?:відкрий|відкрийте|відкриймо|відкриємо|відкриваємо|заспіваймо|заспіваємо|співаємо|увімкни|включи|открой|откройте|откроем|споем|open|sing) )?(?:' + SONGW + '(?: номер| number)?|номер|number) (.+)$');
  var VERB = new RegExp(PRE + '(?:відкрий|відкрийте|відкриймо|відкриємо|відкриваємо|заспіваймо|заспіваємо|співаємо|увімкни|включи|открой|откройте|откроем|споем|open|sing) ');
  function command(text, data) {
    var t = norm(text).replace(/^let s /, 'lets ');
    if (!t) return null;
    // «… пісня номер 25», «… песня номер двадцать пять»: clear enough to count at the end of a longer sentence
    var tail = new RegExp('(?:^| )' + SONGW + ' (?:номер|number) (.+)$').exec(t);
    if (tail && !/(?:співали|співав|співала|пели|пел|пела|sang|минул|прошл)/.test(t) && /^\d+$/.test(tokens(tail[1]).join(' '))) t = tail[0].trim();
    if (t.split(' ').length > 9) return null;
    for (var i = 0; i < PHRASES.length; i++) if (PHRASES[i][1].test(t) || (data && data.hold && PHRASES[i][2] && PHRASES[i][2].test(t))) return { type: PHRASES[i][0] };
    var m = OPEN.exec(t);
    if (!m) return null;
    var asked = VERB.test(t) || !!(data && data.hold);
    if (!asked && new RegExp(PRE + '(?:номер|number) ').test(t)) return null;
    var found = findSongs('пісня ' + m[1], (data && data.songs) || []), numbered = /^\d+$/.test(tokens(m[1]).join(' '));
    if (!found.length) return numbered && data && data.songs && data.songs.length ? { type: 'nosong' } : null;
    var clear = found.length === 1 ? found[0].score >= 0.75 : !numbered && found[0].score >= 0.85 && found[0].score - found[1].score >= 0.15;
    return { type: 'song', matches: found, sure: clear && (numbered || asked) };
  }
  // the words are in the verse on the screen or the next one: that is reading or singing, not a command
  function inText(text, lines) {
    var t = fold(text);
    return !!t && (' ' + fold(lines) + ' ').indexOf(' ' + t + ' ') >= 0;
  }

  // Following a sermon: only passages, every one named in a stretch of ordinary speech. Stricter than a command, so
  // talk does not turn into suggestions: the numbers must stand right by the book, and a chapter alone counts only
  // when «розділ» is said (or for a psalm). «А в сімнадцятому вірші» refers to `context`, the last passage named.
  var CHAPTER = /^(розділ|глав|chapter)/, VERSE = /^(вірш|стих|verse)/;
  function findVerses(text, data, context) {
    var out = [];
    function follow(toks) {
      toks.forEach(function (t, i) {
        if (typeof t !== 'string' || !VERSE.test(t)) return;
        var n = typeof toks[i - 1] === 'number' ? toks[i - 1] : typeof toks[i + 1] === 'number' ? toks[i + 1] : null;
        var last = out[out.length - 1] || context;
        if (n === null || !last) return;
        var r = passage(last.book, [last.chapter, n], data.books, data.counts);
        if (r) out.push(r);
      });
    }
    function scan(toks) {
      var book = findBook(toks, data.books);
      if (!book) { follow(toks); return; }
      scan(toks.slice(0, book.start));
      var nums = [], last = book.end - 1;
      for (var k = book.end; k < toks.length && k - last <= 4 && nums.length < 3; k++) if (typeof toks[k] === 'number') { nums.push(toks[k]); last = k; }
      var said = toks.slice(Math.max(0, book.start - 3), last + 3).some(function (t) { return typeof t === 'string' && CHAPTER.test(t); });
      var r = nums.length ? passage(book.code, nums, data.books, data.counts) : null;
      if (r && (r.verse || said || r.book === 'PSA' || asksToOpen(text))) out.push(r);
      scan(toks.slice(last + 1));
    }
    scan(tokens(text));
    return out;
  }

  // Did the speaker open the passage, or only mention it? Open: asks to open, read or look, or says the reference alone.
  var ASKS = /(^| )(в[іи]дкр[иі](й|єм|вай|ваєм)|(про|за)?чита(єм|йте|ймо|ємо)|прочита[юєи]|зачитаю|подив[іи](м|ть|в[іи]м|ться)|див[іи](ться|мось|мо)|глянь|гляньмо|гляньте|пошука(й|єм)|перейд(ем|іть|имо)|відкриєте|открыва(ем|йте|ете)|погляньмо|погляньте|знайд(іть|и|емо|імо|ім)|звернем|откро(й|ем)|открывай|(про|за)?чита(ем|йте)|прочт(ем|ите)|посмотрим|обратимся|open|turn|read|look)/;
  function asksToOpen(text) { return ASKS.test(fold(String(text || ''))); }
  var AROUND = /^(знову|ще|опять|снова|а|і|и|й|та|так|же|ж|отже|ну|от|вот|ось|тепер|теперь|далі|дальше|до|від|от|из|з|в|у|на|й|перш|друг|трет|євангел|евангел|благовіст|послан|книг|розділ|глав|chapter|вірш|стих|verse|псал|the|of|and|gospel|book)/;
  function opens(text, books) {
    if (asksToOpen(text)) return true;
    var toks = tokens(text), book = findBook(toks, books);
    if (!book) return false;
    var rest = toks.slice(0, book.start).concat(toks.slice(book.end)).filter(function (t) { return typeof t === 'string' && !AROUND.test(t); });
    return !rest.length;
  }

  // Following a reading: has the reader reached the end of what is on the screen, or begun what comes next?
  // Words are compared loosely (recognition mistakes, і/и), short ones are ignored.
  function readWords(s) { return fold(String(s || '').replace(/[\u0300-\u036f](?<!\u0306|\u0308)/g, '')).split(' ').filter(function (w) { return w.length >= 3; }); }
  // how many of `want`, in order, are among the last words heard (longest common subsequence)
  function inOrder(want, heard) {
    var row = heard.map(function () { return 0; }).concat(0);
    want.forEach(function (w) {
      var diag = 0;
      heard.forEach(function (h, j) {
        var up = row[j + 1], same = w === h || (w.length >= 4 && like(w, h) >= 0.7);
        row[j + 1] = same ? diag + 1 : Math.max(up, row[j]);
        diag = up;
      });
    });
    return row[heard.length];
  }
  // `sung`: a held line runs long and the next words must be up before it ends, so the verse also turns as soon as the
  // word before the last one is heard: by then the singer is on the last.
  function readingStep(heard, cur, next, sung) {
    var said = readWords(heard).slice(-9), now = readWords(cur), then = readWords(next);
    if (!then.length || said.length < 2) return false;
    function reached(want) { var n = inOrder(want, said); return want.length >= 2 && n >= Math.min(3, want.length) ? n : 0; }
    var begun = reached(then.slice(0, 4));
    if (begun && begun > inOrder(now.slice(0, 4), said)) return true;
    // the end of the verse counts only when it was just said
    var tail = now.slice(-4);
    // a line sung twice over would turn the page at its first time through
    if (now.length > tail.length + 1 && inOrder(tail, now.slice(0, -tail.length)) >= Math.min(3, tail.length)) return false;
    if (reached(tail) && inOrder(tail.slice(-2), said.slice(-3)) > 0) return !sung || inOrder(tail.slice(-1), said.slice(-3)) > 0 || closing();
    return !!sung && closing();
    function closing() {
      var front = now.slice(-5, -1), need = Math.min(3, front.length);
      if (front.length < 3 || inOrder(front, now.slice(0, -(front.length + 1))) >= need) return false;
      return inOrder(front, said) >= need && inOrder(front.slice(-1), said.slice(-2)) > 0;
    }
  }

  // ------------------------------------------------ singing: repeats written into the songbook, and going back
  // «(х2)», «2х», «- 2 р.», «3р», «|х3», «– двічі» say how often a line (or, on «Приспів», the slide) is sung; they are not
  // sung themselves. «Вся пісня двічі» is about the whole song.
  var WHOLE = /\(?\s*вс[яю]\s+п[іi]сн\S*\s+(двіч[іi]|тричі|\d\s*р\.?)\s*\)?/i;
  var NOTE = /\(?\s*(?:[хx]\s*(\d+)|(\d+)\s*[хx](?![а-яіїєґ])|(\d+)\s*р(?:аз[аиіу]?)?(?![а-яіїєґ])\.?)\s*\)?|(?:[-–—(/]\s*|^\s*)(двічі|тричі)\s*\)?\.?/i;
  function slideText(lines) {
    var words = [], whole = false, all = 0, last = 1;
    (lines || []).forEach(function (line) {
      var s = String(line || '');
      if (WHOLE.test(s)) { whole = true; s = s.replace(WHOLE, ' '); }
      var m = NOTE.exec(s), n = m ? (m[4] ? (/^д/i.test(m[4]) ? 2 : 3) : +(m[1] || m[2] || m[3])) : 1;
      s = s.replace(new RegExp(NOTE.source, 'gi'), ' ').replace(/[|{}\\\/]/g, ' ').trim();
      // «Приспів (х2):» on its own line: the whole slide
      if (/^приспів[\s:.\-–]*$/i.test(s)) { if (n > 1) all = n; return; }
      // a note alone on its line speaks of what stands above it
      if (!readWords(s).length) { if (n > 1) last = n; return; }
      words.push(s);
      last = n;
    });
    var text = words.join(' '), w = readWords(text), tail = w.slice(-4), seen = 1;
    // the same ending written earlier in the slide is sung that many times too
    for (var i = 0; tail.length >= 3 && i + tail.length <= w.length - tail.length; i++)
      if (inOrder(tail, w.slice(i, i + tail.length)) >= 3) { seen++; i += tail.length - 1; }
    var times = seen * (all || last);
    // more than four times cannot be counted by ear with any trust: such a slide waits for what comes after it
    return { text: text, times: times > 4 ? 0 : times, whole: whole };
  }
  // the next slide has been begun
  function begun(heard, cur, next) {
    var said = readWords(heard).slice(-9), want = readWords(next).slice(0, 4), n = inOrder(want, said);
    return want.length >= 2 && n >= Math.min(3, want.length) && n > inOrder(readWords(cur).slice(0, 4), said);
  }
  // the end of a sung slide is near: the next slide must be up before the last word is sung, and words are heard a
  // moment after they are sung, so hearing the third word from the end is enough
  // `all`: everything heard since this slide came up. Turning early needs half of the slide among it, so a few
  // misheard words near the start cannot turn the page half way through.
  function ending(heard, cur, all) {
    var said = readWords(heard).slice(-9), since = all === undefined ? null : readWords(all), now = readWords(cur), tail = now.slice(-4);
    // close together among the latest words: words scattered over the whole slide say nothing about where the singer is
    function has(want) { return want.length >= 2 && inOrder(want, said.slice(-6)) >= Math.min(3, want.length); }
    if (said.length < 2) return false;
    if (has(tail) && inOrder(tail.slice(-1), said.slice(-3)) > 0) return true;
    // one or two words before the end; a short slide only one, or it would turn half way through
    function near(k) {
      var front = now.slice(-4 - k, -k), need = Math.min(3, front.length);
      if (front.length < 3 || (k > 1 && now.length < 7) || !has(front) || !inOrder(front.slice(-1), said.slice(-2))) return false;
      if (since && inOrder(now.slice(0, -k), since) * 2 < now.length - k) return false;
      // the same words earlier in the slide, with another ending: not there yet
      return inOrder(front, now.slice(0, -front.length - k)) < need || inOrder(tail, now.slice(0, -tail.length)) >= 3;
    }
    return near(1) || near(2);
  }
  // The people have gone back: the words just sung open a slide shown before (`slides`: its number → its words). Never
  // when they could belong to the slide on the screen or the one after it, or open two different slides.
  function backTo(heard, i, slides, cur, next) {
    var said = readWords(heard).slice(-7), here = readWords(cur), after = readWords(next).slice(0, 6), hits = [];
    if (said.length < 3) return -1;
    Object.keys(slides).forEach(function (k) {
      var all = readWords(slides[k]), want = all.slice(0, 4);
      if (+k === i || want.length < 3 || inOrder(want, said) < 3 || !inOrder(want.slice(-2), said.slice(-2))) return;
      if (inOrder(want, here) >= 3 || inOrder(want, after) >= 3) return;
      hits.push({ i: +k, text: all.join(' ') });
    });
    if (!hits.length || hits.some(function (h) { return h.text !== hits[0].text; })) return -1;
    // the same refrain written several times: the nearest one before
    var before = hits.filter(function (h) { return h.i < i; }).sort(function (a, b) { return b.i - a.i; });
    return (before[0] || hits[0]).i;
  }

  // ------------------------------------------------ a verse quoted without saying where it is from
  // `rows`: [book, chapter, verse, text] of one translation. Words are compared by their first five letters, so endings
  // and many recognition mistakes do not matter, and a rare word weighs more than a common one.
  function stems(s) { return readWords(s).map(function (w) { return w.slice(0, 5); }); }
  function quoteIndex(rows) {
    var words = rows.map(function (r) { return stems(r[3]); }), at = Object.create(null);
    words.forEach(function (w, i) { w.forEach(function (s) { var l = at[s] || (at[s] = []); if (l[l.length - 1] !== i) l.push(i); }); });
    return { rows: rows, words: words, at: at };
  }
  // The verse the words come from, best first. Four words or more of it, close together and in order, rare enough
  // between them that everyday talk does not find one.
  function findQuote(text, index) {
    var said = stems(text).slice(-16), seen = {}, sum = {}, N = index.rows.length;
    function weight(s) { return Math.log(N / ((index.at[s] || []).length || 1)); }
    if (said.length < 4) return [];
    said.forEach(function (s) {
      var list = index.at[s];
      if (seen[s] || !list || list.length > N / 20) return; // words found everywhere do not point anywhere
      seen[s] = true;
      list.forEach(function (i) { sum[i] = (sum[i] || 0) + weight(s); });
    });
    var best = Object.keys(sum).sort(function (a, b) { return sum[b] - sum[a]; }).slice(0, 60), out = [];
    best.forEach(function (i) {
      var verse = index.words[i], grid = [], a, b;
      for (a = 0; a <= said.length; a++) { grid.push([]); for (b = 0; b <= verse.length; b++) grid[a].push(0); }
      for (a = 1; a <= said.length; a++) for (b = 1; b <= verse.length; b++)
        grid[a][b] = said[a - 1] === verse[b - 1] ? grid[a - 1][b - 1] + weight(said[a - 1]) : Math.max(grid[a - 1][b], grid[a][b - 1]);
      var n = 0, a0 = 0, a1 = 0, b0 = 0, b1 = 0;
      for (a = said.length, b = verse.length; a && b;) {
        if (said[a - 1] === verse[b - 1]) { if (!n) { a1 = a; b1 = b; } a0 = a; b0 = b; n++; a--; b--; } else if (grid[a - 1][b] >= grid[a][b - 1]) a--; else b--;
      }
      var wide = Math.max(a1 - a0, b1 - b0) + 1, got = grid[said.length][verse.length];
      if (n >= 4 && got >= 20 && n >= 0.65 * wide) { var r = index.rows[i]; out.push({ book: r[0], chapter: r[1], verse: r[2], score: got * n / wide }); }
    });
    return out.sort(function (x, y) { return y.score - x.score; }).slice(0, 2);
  }

  // Sung words → the song and its lines. songs carry `lines`. A phrase may start anywhere in the song.
  function findLine(text, songs) {
    var heard = readWords(text);
    if (heard.length < 4) return null;
    var close = (songs || []).map(function (s) {
      if (!s.lines) return null;
      var words = [], at = [], has = {}, count = 0;
      s.lines.forEach(function (l, i) { readWords(l).forEach(function (w) { words.push(w); at.push(i); has[w] = true; }); });
      heard.forEach(function (w) { if (has[w]) count++; });
      return count >= 3 ? { song: s, words: words, at: at, count: count } : null;
    }).filter(Boolean).sort(function (a, b) { return b.count - a.count; }).slice(0, 25);
    var best = null;
    // the first words of a song, even when what follows is sung differently from the book
    function start(t) { return fold(t).split(' ').slice(0, 3).join(' '); }
    var opening = start(text);
    (songs || []).forEach(function (s) {
      if (!s.lines || like(opening, start(s.lines[0])) < 0.85) return;
      if (!best || (best.song.n == null && s.n != null)) best = { song: s, score: 0.65, from: 0, to: 0 };
    });
    close.forEach(function (c) {
      for (var from = 0; from < c.words.length; from++) {
        var part = c.words.slice(from, from + heard.length), n = inOrder(part, heard);
        // of two equal stretches, the one that begins with a word that was sung
        var score = n / heard.length + (heard.indexOf(part[0]) >= 0 ? 0.001 : 0);
        // the same words in two songs: the one with a number in the songbook
        if (score >= 0.6 && (!best || score > best.score || (score === best.score && best.song.n == null && c.song.n != null))) {
          best = { song: c.song, score: score, from: c.at[from], to: c.at[from + part.length - 1] };
        }
      }
    });
    if (best) best.text = best.song.lines.slice(best.from, best.to + 1).join(' / ');
    return best;
  }

  // songs: [{id, n, title, first}]. Matches the title or the first line, or «пісня номер 25».
  function findSongs(text, songs) {
    var toks = tokens(text), asked = false;
    while (toks.length && /^(пісн[яюі]|псалом|номер|співаємо|заспіваємо|відкрий(те)?|песн[яюи]|поем|споем|song|hymn|number|sing)$/.test(toks[0])) { toks.shift(); asked = true; }
    if (asked && toks.length === 1 && typeof toks[0] === 'number') {
      return songs.filter(function (s) { return +s.n === toks[0]; }).map(function (s) { return { song: s, score: 1 }; });
    }
    var said = toks.join(' ');
    if (said.length < 4) return [];
    var words = said.split(' ').length;
    return songs.map(function (s) {
      var score = Math.max.apply(null, [s.title, s.first].filter(Boolean).map(function (line) {
        var all = norm(line).split(' ');
        // People say the start of the line, so compare with the same number of words (±1).
        return Math.max.apply(null, [-1, 0, 1].map(function (d) {
          var part = all.slice(0, Math.max(1, words + d)).join(' ');
          return like(said, part) - (part.length < all.join(' ').length ? 0.02 : 0);
        }));
      }).concat(0));
      return { song: s, score: score };
    }).filter(function (r) { return r.score >= 0.6; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
  }

  function parse(text, data) {
    var step = parseStep(text);
    if (step) return step;
    var verse = parseVerse(text, data.books, data.counts);
    if (verse) return verse;
    var found = findSongs(text, data.songs || []);
    return found.length ? { type: 'song', matches: found } : null;
  }

  // Psalms are numbered two ways: Hebrew (Огієнко, Хоменко: «Господь мій пастир» is 23) and Greek (the Russian
  // Synodal Bible and Турконяк: it is 22). Returns the other number a speaker may have meant, or null.
  function otherPsalm(n, screenIsGreek) {
    if (screenIsGreek) return (n >= 11 && n <= 113) || (n >= 117 && n <= 146) ? n - 1 : null;
    return (n >= 10 && n <= 112) || (n >= 116 && n <= 145) ? n + 1 : null;
  }

  // «переклад Хоменка», «Івана 3:16 Огієнко». trs: the screen's translations, [id, short name, name].
  function fold(s) { return norm(s).replace(/і|ї/g, 'и').replace(/є/g, 'е'); }
  var TR_WORD = /^(переклад|перекладу|перекладом|перекладі|перевод|перевода|переводе|translation|version)$/;
  function findTr(text, trs) {
    var pieces = String(text).split(/([^0-9a-zA-Zа-яА-ЯіїєґІЇЄҐёЁ’ʼ'`]+)/), words = pieces.map(function (w, i) { return i % 2 ? '' : fold(w); });
    var best = null;
    (trs || []).forEach(function (t) {
      var name = fold(String(t[1]).replace(/\(.*\)/, '')).split(' ').filter(Boolean), at = [];
      var all = name.length && name.every(function (part) {
        var stem = part.length >= 7 ? part.slice(0, -2) : part.length >= 5 ? part.slice(0, -1) : part.length === 4 ? part.slice(0, 3) : part;
        for (var i = 0; i < words.length; i++) if (words[i].indexOf(stem) === 0 && words[i].length <= stem.length + 4) { at.push(i); return true; }
        return false;
      });
      // «Турконяк» is also the start of «Турконяк LXX»: the name with more of its words said wins
      if (all && (!best || at.length > best.at.length)) best = { id: t[0], label: t[1], at: at };
    });
    if (!best) return null;
    words.forEach(function (w, i) { if (TR_WORD.test(norm(pieces[i] || ''))) best.at.push(i); });
    best.rest = pieces.map(function (w, i) { return best.at.indexOf(i) >= 0 ? '' : w; }).join('');
    return best;
  }

  // Several commands said in one breath, one result each. A pause shows up as punctuation; a comma splits only before
  // another command, so «Боже, я молю за Україну» stays one song line.
  var COMMAND = /^(пісн|песн|псал|номер|number|song|hymn|psalm|наступн|попередн|следующ|предыдущ|next|previous|назад|далі|дальше)/;
  function parseAll(text, data) {
    var tr = findTr(text, data.translations);
    if (tr) return [{ type: 'tr', id: tr.id, label: tr.label }].concat(commands(tr.rest, data));
    return commands(text, data);
  }
  function commands(text, data) {
    if (!norm(text)) return [];
    var parts = [];
    String(text).split(/([.!?…;,]+)(?=\s*\D)/).forEach(function (piece, i, all) {
      if (i % 2) return;
      var t = piece.trim(), comma = i && /^,+$/.test(all[i - 1]);
      if (!t) return;
      var starts = COMMAND.test(norm(t)) || parseStep(t) || parseVerse(t, data.books, data.counts);
      if (parts.length && comma && !starts) parts[parts.length - 1] += ', ' + t;
      else parts.push(t);
    });
    var out = [], pending = '';
    parts.forEach(function (part) {
      var t = pending ? pending + ' ' + part : part, r = parse(t, data), last = out[out.length - 1];
      // «Івана три. Шістнадцятий вірш»: a piece that means nothing alone may finish the one before it.
      if (!r && last) {
        var joined = parse(last.text + ' ' + part, data);
        if (joined && joined.type === 'verse' && JSON.stringify(joined) !== JSON.stringify(last.result)) { last.text += ' ' + part; last.result = joined; pending = ''; return; }
      }
      if (r) { out.push({ text: t, result: r }); pending = ''; } else pending = t;
    });
    var results = out.map(function (o) { return o.result; });
    if (results.length) return results;
    var whole = parse(text, data);
    return whole ? [whole] : [];
  }

  var api = { quoteIndex: quoteIndex, findQuote: findQuote, passage: passage, slideText: slideText, begun: begun, ending: ending, backTo: backTo, opens: opens, asksToOpen: asksToOpen, openingScore: openingScore, command: command, inText: inText, findLine: findLine, readingStep: readingStep, findVerses: findVerses, otherPsalm: otherPsalm, parseAll: parseAll, parse: parse, tokens: tokens, parseVerse: parseVerse, findSongs: findSongs };
  if (typeof module === 'object') module.exports = api; else root.VoiceMatch = api;
})(this);
