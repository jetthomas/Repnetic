import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Every rule in index.css: its selector, its declarations, and the @-rules it sits inside.
// shortcut: counts braces, which is enough while index.css has no nesting and no braces in strings
const rules = [];
const open = [];
let text = '';
for (const ch of readFileSync(new URL('./index.css', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)) {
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

test('index.css parses into rules', () => {
  assert.equal(open.length, 0);
  assert.ok(rules.length > 300);
});

test('hover styles only apply on a real pointer, so a tap on a phone leaves none stuck', () => {
  const stray = rules.filter(
    (r) => r.selector.includes(':hover') && !r.within.includes('@media (hover: hover)'),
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
