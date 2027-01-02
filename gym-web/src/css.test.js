import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Every rule in styles/: its selector, its declarations, and the @-rules it sits inside.
// shortcut: counts braces, which is enough while they have no nesting and no braces in strings
const rules = [];
const open = [];
let text = '';
const folder = new URL('./styles/', import.meta.url);
const files = readdirSync(folder);
const css = files.map((file) => readFileSync(new URL(file, folder), 'utf8')).join('\n');
for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
  if (ch === '{') {
    open.push(text.trim());
    text = '';
  } else if (ch === '}') {
    const selector = open.pop();
    if (!selector.startsWith('@')) rules.push({ selector, body: text, within: [...open] });
    text = '';
  } else {
    text += ch;
  }
}
const sets = (rule, property) => new RegExp(`(^|;)\\s*${property}\\s*:`).test(rule.body);

test('index.css loads every file in styles/', () => {
  const index = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
  for (const file of files) assert.ok(index.includes(`@import './styles/${file}';`), file);
});

test('the styles parse into rules', () => {
  assert.equal(open.length, 0);
  assert.ok(rules.length > 300);
});

test('hover styles only apply with a mouse or trackpad, so a tap on a phone leaves none stuck', () => {
  const stray = rules.filter(
    (r) =>
      r.selector.includes(':hover') &&
      !r.within.includes('@media (hover: hover) and (pointer: fine)'),
  );
  assert.deepEqual(
    stray.map((r) => r.selector),
    [],
  );
});

test('a focus ring drawn with a shadow also sets an outline, which Windows High Contrast keeps', () => {
  const shadowOnly = rules.filter(
    (r) => r.selector.includes(':focus-visible') && sets(r, 'box-shadow') && !sets(r, 'outline'),
  );
  assert.deepEqual(
    shadowOnly.map((r) => r.selector),
    [],
  );
});

test('spacing sits on the 8-point grid: multiples of 8px, or 4px for a half-step', () => {
  const spacing =
    /(?:^|;)\s*((?:margin|padding|gap|row-gap|column-gap|inset|top|right|bottom|left|scroll-padding)[\w-]*)\s*:([^;]+)/g;
  const off = [];
  for (const r of rules) {
    for (const [, property, value] of r.body.matchAll(spacing)) {
      if ([...value.matchAll(/(\d*\.?\d+)px/g)].some(([, n]) => Number(n) % 4 !== 0))
        off.push(`${r.selector} { ${property}:${value} }`);
    }
  }
  assert.deepEqual(off, []);
});

// Every transition and animation, one item each: a comma inside var() or cubic-bezier() doesn't split
const motion = rules.flatMap((r) =>
  [...r.body.matchAll(/(?:^|;)\s*(transition|animation)\s*:([^;]+)/g)].flatMap(
    ([, property, value]) =>
      value
        .split(/,(?![^(]*\))/)
        .map((item) => item.trim())
        .filter((item) => item !== 'none')
        .map((item) => ({ item, where: `${r.selector} { ${property}: ${item} }` })),
  ),
);

// The light round Upgrade: decoration as Account opens, not an answer to a tap, and it goes round evenly
const glow = ({ where }) => /^\.rim\b/.test(where);

test('UI motion stays under 300ms', () => {
  // The first time in an item is its duration; a second one is its delay
  const ms = (item) => {
    const [, n, unit] = item.match(/(\d*\.?\d+)(ms|s)(?![\w-])/);
    return unit === 's' ? n * 1000 : Number(n);
  };
  // A loop (the skeleton's shine) isn't an answer to a tap, so it may run longer
  assert.deepEqual(
    motion
      .filter((m) => ms(m.item) >= 300 && !m.item.includes('infinite') && !glow(m))
      .map(({ where }) => where),
    [],
  );
});

test("motion uses the app's own curves, never CSS's built-in ones or ease-in", () => {
  assert.ok(motion.length > 10);
  // The Import progress bar follows ImportCard's 100ms steps, so linear joins them into one movement
  const followsProgress = ({ where }) => where.startsWith('.import-btn-left {');
  assert.deepEqual(
    motion
      .filter((m) => !followsProgress(m) && !glow(m) && !/var\(--ease-(out|in-out)\)/.test(m.item))
      .map(({ where }) => where),
    [],
  );
});

test('entrances start at scale 0.95, never 0, and a press scales to 0.97', () => {
  const scales = (r) =>
    [...r.body.matchAll(/(?:^|;)\s*scale\s*:\s*([^;]+)/g)].map(([, v]) => v.trim());
  const keyframes = rules.filter((r) => r.within.some((w) => w.startsWith('@keyframes')));
  assert.deepEqual(
    keyframes.flatMap(scales).filter((v) => v !== '0.95'),
    [],
  );
  assert.deepEqual(
    rules
      .filter((r) => r.selector.includes(':active'))
      .flatMap(scales)
      .filter((v) => v !== '0.97'),
    [],
  );
  // `scale`, not transform: scale(), so a press adds to a control's own transform
  assert.deepEqual(
    rules.filter((r) => /scale\(/.test(r.body)).map((r) => r.selector),
    [],
  );
});

test('a hover never moves the hovered element itself, which would flicker under the pointer', () => {
  const moves =
    /(?:^|;)\s*(transform|translate|scale|rotate|top|left|right|bottom|margin[\w-]*)\s*:/;
  const stray = rules.filter(
    (r) =>
      moves.test(r.body) &&
      // A part of the selector whose last compound is the hovered one
      r.selector.split(',').some((part) => /:hover[^\s>+~]*$/.test(part.trim())),
  );
  assert.deepEqual(
    stray.map((r) => r.selector),
    [],
  );
});

const rule = (selector) => rules.find((r) => r.selector === selector)?.body ?? '';

test("a tab's focus ring sits inside it, so it never draws a second ring round the open tab's pill", () => {
  assert.match(rule('.seg-nav-btn:focus-visible'), /outline-offset:\s*-\d+px/);
});

test("Admin's filters wrap onto another line rather than scroll sideways", () => {
  const filters = rules.filter((r) => /admin-filters/.test(r.selector)).map((r) => r.body);
  assert.ok(filters.length > 0);
  assert.doesNotMatch(filters.join(';'), /flex-wrap:\s*nowrap|overflow-x/);
});

test('a box’s hint has the app’s own grey, or each browser picks one too faint to read', () => {
  const hint = rules.find((r) => r.selector === '::placeholder' && !r.within.length);
  assert.match(hint?.body ?? '', /color: var\(--muted-foreground\)/);
  assert.match(hint.body, /opacity: 1/);
});
