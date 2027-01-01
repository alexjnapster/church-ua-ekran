const assert = require('assert');
global.window = {};
require('../assets/www/books.js');
const { parse, parseAll, otherPsalm, findVerses, readingStep, findLine } = require('./match.js');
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
// Choosing a translation by voice, and the two psalm numberings.
data.translations = [['UBIO', 'Огієнко'], ['UTT', 'Турконяк LXX'], ['HOM', 'Хоменко'], ['UKRK', 'Куліш'], ['CUV23', 'Сучасний УБТ'], ['UMT', 'Сучасна мова'], ['PPCH', 'Попченко (НЗ)'], ['TUB', 'Турконяк']];
const trName = r => r.type === 'tr' ? 'переклад ' + r.id : name(r);
for (const [said, want] of [
  ['Переклад Хоменка', ['переклад HOM']],
  ['Івана 3:16, переклад Огієнка.', ['переклад UBIO', 'Івана 3:16']],
  ['Перевод Куліша', ['переклад UKRK']],
  ['Переклад Турконяка', ['переклад TUB']],
  ['Турконяк LXX', ['переклад UTT']],
  ['Сучасна мова', ['переклад UMT']],
  ['Псалом 22', ['Псалми 22']],
]) {
  const got = parseAll(said, data).map(trName);
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL', said, '→', got, 'want', want); }
}
assert.deepStrictEqual([22, 9, 10, 114, 119].map(n => otherPsalm(n, false)), [23, null, 11, null, 120]);
assert.deepStrictEqual([23, 10, 11, 147].map(n => otherPsalm(n, true)), [22, null, 10, null]);
delete data.translations;
// Following a sermon: passages out of ordinary speech, nothing from talk without one.
let context = null;
for (const [said, want] of [
  ['дорогі друзі сьогодні ми поговоримо про любов як написано в Євангелії від Івана в третьому розділі в шістнадцятому вірші бо так Бог полюбив світ', ['Івана 3:16']],
  ['а в сімнадцятому вірші читаємо далі', ['Івана 3:17']],
  ['апостол Павло пише у Римлян восьмий розділ', ['Римлян 8']],
  ['двадцять восьмий вірш каже нам', ['Римлян 8:28']],
  ['це схоже на Матвія 5:9 і на перше коринфянам тринадцять чотири', ['Матвія 5:9', '1 Коринтян 13:4']],
  ['давайте згадаємо псалом двадцять два', ['Псалми 22']],
  ['Іван мав двох синів і жив у місті тридцять років', []],
  ['нас було п\'ятеро а стало троє', []],
  ['Марка я знаю вже три роки', []],
  ['в першому вірші цієї пісні', ['Псалми 22:1']],
  // a real sermon, 31 Dec 2026
  ['В буті 3:15. Написано, що у жінки буде дитина. В Івана 3.16. Бог каже, що для людства є спас.', ['Буття 3:15', 'Івана 3:16']],
  ['Другому від Петра, третій розділ, 16 вірш сказано.', ['2 Петра 3:16']],
  ['Що це як проповідь в часи Ноє?', []],
]) {
  const found = findVerses(said, data, context), got = found.map(r => r.label);
  context = found[found.length - 1] || context;
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL', said, '→', got, 'want', want); }
}
// Following a reading.
const v16 = 'Так бо Бог полюбив світ, що дав Сина Свого Однородженого, щоб кожен, хто вірує в Нього, не згинув, але мав життя вічне.';
const v17 = 'Бо Бог не послав Свого Сина на світ, щоб Він світ засудив, але щоб через Нього світ спасся.';
for (const [heard, want] of [
  ['так бо бог полюбив світ', false],
  ['що дав сина свого однородженого щоб кожен', false],
  ['хто вірує в нього не згинув але мав життя вічне', true],
  ['не згинув але мав життя вичне', true],
  ['бо бог не послав свого сина', true],
  ['дорогі друзі подумаймо про це разом', false],
  ['мав життя вічне і це дуже важливо для кожного з нас сьогодні', false],
]) if (readingStep(heard, v16, v17) !== want) { bad++; console.log('FAIL reading', heard, 'want', want); }
assert.strictEqual(readingStep('блаженні убогі духом', 'Блаженні убогі духом, бо їхнє Царство Небесне.', 'Блаженні засмучені, бо вони будуть утішені.'), false);
assert.strictEqual(readingStep('тиха ніч свята ніч', 'Тиха ніч, свята ніч! Усе спить, тиха ніч, свята ніч!', 'Ангели співають хвалу'), false);
for (const [said, want] of many) {
  const got = sayAll(said);
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL', said, '→', got, 'want', want); }
}
// A sung verse turns while its last word is still being sung: the word before it is enough.
const sv = 'Нехай пісня лине, нехай дзвенить понад садом.', sn = 'Росяний ранок прийшов у долину';
assert.strictEqual(readingStep('нехай пісня лине нехай дзвенить понад', sv, sn, true), true);
assert.strictEqual(readingStep('нехай пісня лине нехай дзвенить', sv, sn, true), false);
assert.strictEqual(readingStep('пісня лине понад', sv, sn, true), false);
// two lines that differ only in their last word: not at the first of them
assert.strictEqual(readingStep('святий святий наш добрий пастир', 'Святий святий наш добрий пастир вічний, святий святий наш добрий пастир правди', sn, true), false);
assert.strictEqual(readingStep('лине нехай дзвенить понад садом', sv, sn, true), true);
assert.strictEqual(readingStep('росяний ранок прийшов у долину', sv, sn, true), true);
// Repeats written into the songbook, and going back. Invented words.
const { slideText, begun, ending, backTo } = require('./match.js');
for (const [lines, times, whole] of [
  [['Тихий вечір над рікою', 'Зорі світять понад полем'], 1],
  [['Тихий вечір над рікою', 'Зорі світять понад полем (х2)'], 2],
  [['Зорі світять понад полем (2х)'], 2], [['Зорі світять понад полем - 2 р.'], 2], [['Зорі світять понад полем / 2р.'], 2],
  [['Зорі світять понад полем, (3р)  \\'], 3], [['Зорі світять понад полем |х3'], 3], [['Зорі світять понад полем. – двічі'], 2],
  [['ПРИСПІВ (х2):', 'Зорі світять понад полем'], 2], [['Зорі світять понад полем.}', '2 р.'], 2],
  [['Зорі світять понад полем (х14)'], 0], [['Зорі світять понад полем (х2)', 'Тихий вечір над рікою'], 1],
  [['Зорі світять понад полем', '(вся пісня двічі)'], 1, true], [['(всю пісню двічі)', 'Зорі світять понад полем'], 1, true],
  [['Я двічі бачив ранок у долині'], 1], [['Понад полем зорі світять ясно', 'Понад полем зорі світять ясно'], 2],
]) {
  const got = slideText(lines);
  assert.deepStrictEqual([got.times, got.whole], [times, !!whole], lines.join(' / '));
  assert.ok(!/[хx]\d|\dр|двічі$|\|/.test(got.text.replace('Я двічі', '')), 'note left in: ' + got.text);
}
assert.ok(ending('зорі світять понад', 'Тихий вечір над рікою, зорі світять понад полем'));
// a word earlier still: the third from the end is enough in a long slide, not in a short one, nor half way through
assert.ok(ending('рікою зорі світять', 'Тихий вечір над рікою, зорі світять понад полем'));
assert.ok(!ending('тихий вечір над', 'Тихий вечір над рікою, зорі світять понад полем'));
assert.ok(!ending('ранкове світло ласка', 'Ранкове світло ласка нова щодня'));
assert.ok(!ending('святий наш добрий', 'Святий наш добрий пастир вічний, святий наш добрий друг завжди'));
assert.ok(begun('росяний ранок прийшов', 'тихий вечір над рікою', 'росяний ранок прийшов у долину'));
const slides = { 0: 'Ранкове світло ласка нова щодня', 1: 'Славлю Тебе мій вірний Боже повік', 2: 'Вечірня тиша мир серцю даруєш', 3: 'Славлю Тебе мій вірний Боже повік' };
assert.strictEqual(backTo('даруєш славлю тебе мій вірний', 4, slides, 'Дорога веде мене додому', ''), 3);
assert.strictEqual(backTo('ранкове світло ласка', 4, slides, 'Дорога веде мене додому', ''), 0);
assert.strictEqual(backTo('ранкове світло', 4, slides, 'Дорога веде мене додому', ''), -1);
assert.strictEqual(backTo('ранкове світло ласка', 4, slides, 'І знову ранкове світло ласка приходить', ''), -1);
assert.strictEqual(backTo('ранкове світло ласка', 4, slides, 'Дорога веде', 'Ранкове світло ласка нова'), -1);
assert.strictEqual(backTo('ранкове світло ласка', 4, { 0: slides[0], 2: 'Ранкове світло ласка для всіх людей' }, 'Дорога веде', ''), -1);
// «пісня номер …» at the end of a sentence opens the song; talk about an earlier one does not
const ask = require('./match.js').command;
for (const t of ['пісня номер 25', 'песня номер двадцать пять', 'а зараз ми всі разом з вами заспіваємо пісню номер двадцять п’ять', 'давайте все вместе встанем и споем песню номер 25'])
  assert.deepStrictEqual([ask(t, { songs }).type, ask(t, { songs }).sure], ['song', true], t);
assert.strictEqual(ask('минулої неділі ми всі разом співали пісню номер 25', { songs }), null);
assert.strictEqual(ask('номер 25', { songs }), null);
// A quoted verse, found among many. Invented verses stand in for the Bible.
const { quoteIndex, findQuote } = require('./match.js');
const words = n => ['к' + String.fromCharCode(1072 + n % 31, 1072 + (n / 31 | 0) % 31, 1072 + (n / 961 | 0) % 31) + 'ат'];
const rows = Array.from({ length: 3000 }, (_, i) => ['GEN', 1, i + 1, [0, 1, 2, 3, 4].map(k => words(i * 5 + k)).join(' ')]);
rows.push(['JHN', 3, 16, 'Садівник посадив молоду яблуню біля старого колодязя навесні']);
const idx = quoteIndex(rows);
assert.deepStrictEqual(findQuote('як сказано садівник посадив молоду яблуню біля колодязя', idx).map(h => h.book + ' ' + h.verse), ['JHN 16']);
assert.strictEqual(findQuote('садівник посадив яблуню', idx).length, 0);
assert.strictEqual(findQuote('сьогодні ми поговоримо про те як ми живемо разом', idx).length, 0);
// words from the start of a slide and one recent word must not add up to its end
assert.ok(!ending('садом ніч тиха зорі поле ріка буде садом', 'Буду садом тиха ніч садом квітне'));
// Singing: the words find the song and the lines, from the start or from the middle. Invented words.
const verse = ['Тихий вечір над рікою знову,', 'Зорі світять понад полем.', 'Я співаю пісню про дорогу,', 'Про дорогу в рідний дім.'];
const sung = [{ n: 1, title: 'Інша', lines: ['Ранкове світло, ласка нова щодня', 'Вечірня тиша, мир серцю даруєш'] },
  { n: null, title: 'Копія', lines: verse }, { n: 46, title: 'Тихий вечір', lines: verse }];
for (const [said, want] of [
  ['Тихий вечір над рікою, над тихою рікою, я співаю пісню про дорогу, про дорогу в рідний дім.', [46, 0]],
  ['я співаю пісню про дорогу про дорогу в рідний дім', [46, 2]],
  ['мир серцю даруєш вечірня тиша мир серцю даруєш', [1, 1]],
  ['дорогі друзі сьогодні ми поговоримо про інше', null],
  ['то тихий вечір був колись давно', null],
  ['та тихий вечір над водою плине', [46, 0]],
]) {
  const r = findLine(said, sung), got = r && [r.song.n, r.from];
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL singing', said, '→', got, 'want', want); }
}
// spoken phrases: only a whole phrase is a command
const { command, inText } = require('./match.js');
const book = [{ n: 25, title: 'Ранкове світло', first: 'Ранкове світло' }, { n: 58, title: 'Вечірня тиша', first: 'Вечірня тиша' }];
for (const [said, want, hold] of [
  ['Наступний куплет.', 'next'], ['А тепер наступний вірш', 'next'], ['Следующий куплет', 'next'], ['Next verse.', 'next'], ['Куплет назад', 'prev'], ['Попередній вірш', 'prev'],
  ['Ще раз.', 'again'], ['Давайте ще раз', 'again'], ['One more time', 'again'], ['Спочатку', 'restart'], ['Приспів', 'chorus'], ['Стоп', 'stop'],
  ['Наступна пісня', 'nextsong'], ['Відкриймо пісню 25', 'song 25'], ['Let’s open song number 58', 'song 58'], ['Заспіваємо пісню вечірня тиша', 'song 58'], ['Пісня номер двадцять п’ять', 'song 25'],
  ['Далі.', null], ['Далі.', 'next', true], ['Назад', 'prev', true],
  ['І далі апостол пише про любов', null], ['Ми ще раз прочитаємо це місце', null], ['Наступний куплет ми заспіваємо стоячи', null], ['Спочатку було Слово', null], ['Пісня номер 300', 'nosong'],
]) {
  const r = command(said, { songs: book, hold }), got = r ? (r.type === 'song' ? 'song ' + r.matches[0].song.n : r.type) : null;
  if (got !== want) { bad++; console.log('FAIL phrase', said, '→', got, 'want', want); }
}
assert.ok(inText('ще раз', 'і я скажу це ще раз тобі') && !inText('наступний куплет', 'ранкове світло'));
// the first lines, sung (invented words)
const { openingScore } = require('./match.js');
const opening = 'Тихий вечір над рікою лягає на поля і гаї';
assert.ok(openingScore('тихий вечір над рікою лягає на поля', opening) >= 5);
assert.ok(openingScore('тихи вечір буль рікою лягає', opening) > 0);
assert.strictEqual(openingScore('сьогодні ми поговоримо про тихий вечір над рікою', opening), 0);
assert.strictEqual(openingScore('тихий вечір', opening), 0);
// opening a passage against mentioning it
const { opens } = require('./match.js');
for (const t of ['відкриймо івана три шістнадцять', 'Прочитаємо Римлян 8:28', 'давайте подивимось у буття 1 розділ', 'Івана 3:16', 'Євангелія від Івана 3 розділ 16 вірш', 'а тепер Матвія 5:9', 'откроем от Иоанна 3:16', 'turn to John 3:16']) assert.ok(opens(t, window.BOOKS_UA), 'opens: ' + t);
for (const t of ['як написано в Івана 3:16', 'ми вже читали минулого тижня Римлян 8:28', 'пам\'ятаєте що сказано в Матвія 5:9', 'про це говорить Буття 1:1 і багато інших місць']) assert.ok(!opens(t, window.BOOKS_UA), 'mention: ' + t);
console.log(bad ? `${bad} failed` : `${many.length}/${many.length} multi-command passed`);
assert.strictEqual(bad, 0);
