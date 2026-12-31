/* Russian and English book names, added to books.js (same book order) so a reference can be said in either language.
   Russian «1–4 Царств» are the Ukrainian 1–2 Самуїлова and 1–2 Царів. */
(function (root) {
  var RU = 'Бытие,Исход,Левит,Числа,Второзаконие,Иисус Навин,Книга Судей,Руфь,1 Царств,2 Царств,3 Царств,4 Царств,1 Паралипоменон,2 Паралипоменон,Ездры,Неемии,Есфирь,Иова,Псалтирь,Притчи,Екклесиаст,Песня Песней,Исаии,Иеремии,Плач Иеремии,Иезекииля,Даниила,Осии,Иоиля,Амоса,Авдия,Ионы,Михея,Наума,Аввакума,Софонии,Аггея,Захарии,Малахии,Матфея,Марка,Луки,Иоанна,Деяния,Римлянам,1 Коринфянам,2 Коринфянам,Галатам,Ефесянам,Филиппийцам,Колоссянам,1 Фессалоникийцам,2 Фессалоникийцам,1 Тимофею,2 Тимофею,Титу,Филимону,Евреям,Иакова,1 Петра,2 Петра,1 Иоанна,2 Иоанна,3 Иоанна,Иуды,Откровение'.split(',');
  var EN = 'Genesis,Exodus,Leviticus,Numbers,Deuteronomy,Joshua,Judges,Ruth,1 Samuel,2 Samuel,1 Kings,2 Kings,1 Chronicles,2 Chronicles,Ezra,Nehemiah,Esther,Job,Psalms,Proverbs,Ecclesiastes,Song of Songs,Isaiah,Jeremiah,Lamentations,Ezekiel,Daniel,Hosea,Joel,Amos,Obadiah,Jonah,Micah,Nahum,Habakkuk,Zephaniah,Haggai,Zechariah,Malachi,Matthew,Mark,Luke,John,Acts,Romans,1 Corinthians,2 Corinthians,Galatians,Ephesians,Philippians,Colossians,1 Thessalonians,2 Thessalonians,1 Timothy,2 Timothy,Titus,Philemon,Hebrews,James,1 Peter,2 Peter,1 John,2 John,3 John,Jude,Revelation'.split(',');
  // «буті»: «Буття» as the recogniser heard it in a real sermon
  var ALIASES = { GEN: ['буті'], PSA: ['псалом', 'psalm'], PRO: ['притч'], ACT: ['деяния апостолов', 'acts of the apostles'], REV: ['откровения', 'revelations'],
    SNG: ['song of solomon'], JHN: ['иоан', 'иван'], MAT: ['матфей'], LUK: ['лука'] };
  function add(B) {
    function key(s) { return s.toLowerCase().replace(/ё/g, 'е').replace(/[^0-9a-zа-яєіїґ]+/g, ''); }
    B.books.forEach(function (b, i) {
      [RU[i], EN[i]].concat(ALIASES[b[0]] || []).forEach(function (n) { if (n && !B.names[key(n)]) B.names[key(n)] = b[0]; });
    });
    return B;
  }
  if (typeof module === 'object') module.exports = add; else add(root.BOOKS_UA);
})(this);
