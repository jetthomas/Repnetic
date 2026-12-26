import en from './text/en.json' with { type: 'json' };

// Every word the app shows is in text/en.json, by the file that shows it, and its translations sit
// beside it with the same keys, all but the admin's, which stay in English. [code, its own name for
// itself, the locale for dates and numbers]: Māori takes New Zealand's (dateOf), as few browsers have
// its own
export const LANGUAGES = [
  ['en', 'English', 'en-AU'],
  ['mi', 'Te reo Māori', 'en-NZ'],
  ['es', 'Español', 'es-ES'],
  ['fr', 'Français', 'fr-FR'],
  ['de', 'Deutsch', 'de-DE'],
  ['pt', 'Português', 'pt-BR'],
  ['zh', '中文', 'zh-CN'],
  ['ja', '日本語', 'ja-JP'],
  ['hi', 'हिन्दी', 'hi-IN'],
  ['ar', 'العربية', 'ar'],
];

// Read once: picking another language loads the app again (Account > App)
const picked = globalThis.window?.localStorage.getItem('language');
export const LANGUAGE = LANGUAGES.some(([code]) => code === picked) ? picked : 'en';

// Waited for here, so every file that imports this one can use t() straight away
let words = en;
if (LANGUAGE !== 'en')
  try {
    words = (await import(`./text/${LANGUAGE}.json`)).default;
  } catch {
    // No signal, and never kept on this phone: English this time
  }

// The phone's own way of writing dates and numbers when it's in this language ("en-GB"), else the usual one
const phones = Intl.DateTimeFormat().resolvedOptions().locale;
const usual = LANGUAGES.find(([code]) => code === LANGUAGE)[2];
export const LOCALE =
  (phones.split('-')[0] === usual.split('-')[0] ? phones : usual) +
  // The digits the rest of the app draws, such as the ones typed into a set
  (LANGUAGE === 'ar' ? '-u-nu-latn' : '');

const plurals = new Intl.PluralRules(LOCALE);

export const DIR = LANGUAGE === 'ar' ? 'rtl' : 'ltr';

// "80 kg × 8": in Arabic the × needs the mark, or the reps jump to the other side of the weight
export const TIMES = DIR === 'rtl' ? '\u200f×' : '×';
// "+250": and a sign needs one to stay in front of its number
export const [PLUS, MINUS] = DIR === 'rtl' ? ['\u200e+', '\u200e−'] : ['+', '−'];

// Another language: kept on this device, and the app starts again in it. One this version of the app
// doesn't have yet is left alone
export function switchTo(language) {
  if (language === LANGUAGE || !LANGUAGES.some(([code]) => code === language)) return;
  window.localStorage.setItem('language', language);
  window.location.reload();
}

// The text for 'file.key'; one with a count, in the form `n` takes ("1 set", "2 sets")
export function template(key, n) {
  const [file, name] = key.split('.');
  const text = words[file]?.[name] ?? en[file][name];
  return typeof text === 'string' ? text : (text[plurals.select(n)] ?? text.other);
}

// 72.5, or 72,5 in German. No "1,234": a year is a number too
export const num = (n) =>
  n.toLocaleString(LOCALE, { useGrouping: false, maximumFractionDigits: 20 });

// A date, or just its day or month. In Māori it's New Zealand's with the names swapped
const MAORI =
  'Rātapu Mane Tūrei Wenerei Tāite Paraire Rāhoroi Hānuere Pēpuere Māehe Āperira Mei Hune Hūrae Ākuhata Hepetema Oketopa Noema Tīhema'.split(
    ' ',
  );
const ENGLISH = 'SunMonTueWedThuFriSatJanFebMarAprMayJunJulAugSepOctNovDec';
export function dateOf(d, options) {
  if (LANGUAGE !== 'mi') return d.toLocaleDateString(LOCALE, options);
  if (options.weekday === 'narrow') return dateOf(d, { weekday: 'short' })[0];
  const long = [options.weekday, options.month].includes('long');
  return d.toLocaleDateString(LOCALE, options).replace(/[A-Z][a-z]{2,}/g, (name) => {
    const maori = MAORI[ENGLISH.indexOf(name.slice(0, 3)) / 3];
    return long ? maori : maori.slice(0, 3);
  });
}

// A label inside a sentence, in small letters: a name (German nouns keep their capital), or a phrase
export const lower = (name) => (LANGUAGE === 'de' ? name : name.toLowerCase());
export const lowerFirst = (phrase) => phrase[0].toLowerCase() + phrase.slice(1);

// "chest, back and biceps"
const and = new Intl.ListFormat(LOCALE);
export const listOf = (words) =>
  and
    .formatToParts(words)
    .map(({ type, value }) =>
      type === 'literal' && LANGUAGE === 'mi' ? value.replace(/,? and /, ' me ') : value,
    )
    .join('');

// {name} in it, filled in from `values`
export const fill = (text, values) =>
  text.replace(/\{(\w+)\}/g, (_, name) =>
    typeof values[name] === 'number' ? num(values[name]) : values[name],
  );

export const t = (key, values = {}) => fill(template(key, values.n), values);

// The key of a name the code or the API knows in English: 'lower back' -> 'lowerback'
export const keyOf = (english) => english.toLowerCase().replace(/[^a-z0-9]/g, '');
