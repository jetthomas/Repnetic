import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LANGUAGES } from './text.js';

const read = (code) =>
  JSON.parse(readFileSync(new URL(`./text/${code}.json`, import.meta.url), 'utf8'));
const en = read('en');

// Only the admin sees these, so they stay in English
const ADMIN = [
  'adminActivity',
  'adminHealth',
  'adminMarketing',
  'adminNotices',
  'adminScreen',
  'discountCodes',
  'discounts',
  'perDay',
];

// The {name}s and <0>s in a text: a word lost here is a gap on the screen, one too many is a crash
const marks = (text) => new Set(text.match(/\{\w+\}|<\/?\d+\/?>/g) ?? []);
const same = (a, b) => a.size === b.size && [...a].every((m) => b.has(m));

test('every language has a file, and every file is a language', () => {
  assert.deepEqual(
    readdirSync(new URL('./text/', import.meta.url)).sort(),
    LANGUAGES.map(([code]) => `${code}.json`).sort(),
  );
});

for (const [code] of LANGUAGES.slice(1))
  test(`${code}: every text, with the same gaps to fill as the English`, () => {
    const words = read(code);
    const wanted = Object.keys(en).filter((file) => !ADMIN.includes(file));
    assert.deepEqual(Object.keys(words).sort(), wanted.sort());
    const forms = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    for (const file of wanted) {
      assert.deepEqual(Object.keys(words[file]).sort(), Object.keys(en[file]).sort(), file);
      for (const [key, english] of Object.entries(en[file])) {
        const text = words[file][key];
        const at = `${file}.${key}`;
        assert.equal(typeof text, typeof english, at);
        if (typeof english === 'string') {
          assert.ok(text.trim() && same(marks(text), marks(english)), `${at}: ${text}`);
          continue;
        }
        assert.ok(same(marks(text.other), marks(english.other)), `${at}: ${text.other}`);
        for (const [form, one] of Object.entries(text)) {
          assert.ok(forms.includes(form), `${at}: no form "${form}" in ${code}`);
          const known = marks(english.other);
          assert.ok(one.trim() && [...marks(one)].every((m) => known.has(m)), `${at}: ${one}`);
        }
      }
    }
  });

// Someone who steers the phone by voice says the word they see
test('Prev and Next are read out with the word on the button in them, in every language', () => {
  for (const [code] of LANGUAGES) {
    const words = read(code);
    const has = (name, word) => name.toLocaleLowerCase(code).includes(word.toLocaleLowerCase(code));
    for (const [group, prev, next] of [
      ['caloriesScreen', 'previousDay', 'nextDay'],
      ['clientOverview', 'previousDay', 'nextDay'],
      ['workoutCalendar', 'previousMonth', 'nextMonth'],
    ]) {
      const w = words[group];
      assert.ok(has(w[prev], w.prev), `${code} ${group}: "${w[prev]}" for "${w.prev}"`);
      assert.ok(has(w[next], w.next), `${code} ${group}: "${w[next]}" for "${w.next}"`);
    }
  }
});

test('every text the code asks for is in the English file', () => {
  const src = new URL('./', import.meta.url);
  let asked = 0;
  for (const file of readdirSync(src).filter((f) => /\.jsx?$/.test(f) && !f.includes('.test.')))
    for (const [, key] of readFileSync(new URL(file, src), 'utf8').matchAll(
      /\b(?:t|rich|template)\(\s*'(\w+\.\w+)'/g,
    )) {
      const [group, name] = key.split('.');
      assert.ok(en[group]?.[name], `${file}: ${key}`);
      asked += 1;
    }
  assert.ok(asked > 1000, `only ${asked} found`);
});

test('no words in the CSS, where they would stay English', () => {
  const folder = new URL('./styles/', import.meta.url);
  const css = readdirSync(folder)
    .map((file) => readFileSync(new URL(file, folder), 'utf8'))
    .join('\n');
  const drawn = [...css.matchAll(/content: '((?:\\.|[^'])*)'/g)].map(([, text]) => text);
  assert.ok(drawn.length);
  // \A is a line break
  for (const text of drawn) assert.doesNotMatch(text.replace(/\\A/g, ''), /\p{L}/u);
});
