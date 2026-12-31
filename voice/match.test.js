const assert = require('assert');
global.window = {};
require('../assets/www/books.js');
const { parse, parseAll } = require('./match.js');
require('./books-more.js')(window.BOOKS_UA);
const songs = [
  { id: 1, n: 1, title: 'О благодать', first: 'О благодать, спасенний я' },
  { id: 2, n: 25, title: 'Великий Бог', first: 'О Боже мій, коли на світ погляну' },
  { id: 3, n: 3, title: 'Тиха ніч', first: 'Тиха ніч, свята ніч' },
];
const data = { books: window.BOOKS_UA, counts: window.BIBLE_COUNTS, songs };
const say = t => { const r = parse(t, data); return r && (r.type === 'verse' ? r.label : r.type === 'song' ? 'пісня ' + r.matches[0].song.n : r.type); };
const name = r => r && (r.type === 'verse' ? r.label : r.type === 'song' ? 'пісня ' + r.matches[0].song.n : r.type);
const sayAll = t => parseAll(t, data).map(name);
const cases = [
  ['Івана 3:16', 'Івана 3:16'],
  ['івана три шістнадцять', 'Івана 3:16'],
  ['Євангелія від Івана, третій розділ, шістнадцятий вірш.', 'Івана 3:16'],
  ['Відкрийте Перше послання до коринтян тринадцять', '1 Коринтян 13'],
  ['друге тимофія три шістнадцять', '2 Тимофія 3:16'],
  ['псалом сто дев\'ятнадцять сто п\'ять', 'Псалми 119:105'],
  ['послання до галатів два двадцять', 'Галатів 2:20'],
  ['Матвія п\'ять з третього по дванадцятий', 'Матвія 5:3–12'],
  ['римлянам вісім двадцять вісім', 'Римлян 8:28'],
  ['Юди двадцять', 'Юди 1:20'],
  ['буття перший розділ перший вірш', 'Буття 1:1'],
  ['Івана тридцять один', null],
  ['наступний вірш', 'next'],
  ['назад', 'prev'],
  ['пісня номер двадцять п\'ять', 'пісня 25'],
  ['співаємо тиха ніч', 'пісня 3'],
  ['о боже мій коли на світ', 'пісня 25'],
  ['о благодать спасенний', 'пісня 1'],
  ['от Иоанна третья глава шестнадцатый стих', 'Івана 3:16'],
  ['первое коринфянам тринадцать', '1 Коринтян 13'],
  ['Римлянам восемь двадцать восемь', 'Римлян 8:28'],
  ['следующий стих', 'next'],
  ['John three sixteen', 'Івана 3:16'],
  ['first Corinthians thirteen', '1 Коринтян 13'],
  ['Psalm one hundred nineteen verse five', 'Псалми 119:5'],
  ['next verse', 'next'],
  ['Івана Т16.', 'Івана 3:16'],
  ['дякую всім хто прийшов сьогодні', null],
];
// Several commands in one breath (the owner's second iPhone report).
const many = [
  ['Івана 3.16, пісня номер 25', ['Івана 3:16', 'пісня 25']],
  ['Номер 25, Псалом 22, наступний вірш.', ['пісня 25', 'Псалми 22', 'next']],
  ['Іоанна 3.16, Псалом 22. Джон Фрічна...', ['Івана 3:16', 'Псалми 22']],
  ['Иоанна 3.16. Псалом 1000...', ['Івана 3:16']],
  ['John 316, sound 22.', ['Івана 3:16']],
  ['Івана три. Шістнадцятий вірш.', ['Івана 3:16']],
  ['о боже мій, коли на світ', ['пісня 25']],
];
let bad = 0;
for (const [said, want] of cases) {
  const got = say(said);
  if (got !== want) { bad++; console.log('FAIL', said, '→', got, 'want', want); }
}
console.log(`${cases.length - bad}/${cases.length} passed`);
for (const [said, want] of many) {
  const got = sayAll(said);
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL', said, '→', got, 'want', want); }
}
console.log(bad ? `${bad} failed` : `${many.length}/${many.length} multi-command passed`);
assert.strictEqual(bad, 0);
