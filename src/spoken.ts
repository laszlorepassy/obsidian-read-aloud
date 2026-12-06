/**
 * What the voice is given for a sentence. The note's text is changed only on
 * its way to the speech engine: formulas become words, operators are spoken
 * ("a * b" is "a times b"), dates and durations are put in the order the
 * voice reads naturally, code-style words are split, a decimal point becomes
 * a comma where the language writes one, and a pronunciation lexicon of
 * the user's can respell words.
 *
 * The steps follow the listen player of SpocWeb.Capture (SpokenText), in the
 * same order; the split of joined words is this plugin's own. They depend on
 * the language of the voice: German, English and Hungarian have operator and
 * date words, any other language keeps its symbols and written dates.
 *
 * The Hungarian words are a first proposal, not yet checked by a native speaker.
 */
import { splitJoinedWords } from './segmenter.ts';
import { mathAsWords } from './spoken-math.ts';

/** One line of the pronunciation lexicon. */
export interface LexiconEntry {
  written: string;
  spoken: string;
  /** Two-letter language, or null for every language. */
  lang: string | null;
}

export interface SpokenOptions {
  /** The text is a heading: it gets a full stop if it has no end punctuation. */
  heading?: boolean;
  lexicon?: readonly LexiconEntry[];
}

/** The two-letter language of a voice: `de` for `de_DE-thorsten-medium.onnx` or `de-DE-KatjaNeural`; empty if unknown. */
export function languageOfVoice(model: string | null | undefined): string {
  const name = (model ?? '').split(/[\\/]/).pop() ?? '';
  const m = /^([a-z]{2,3})(?:[-_]|$)/i.exec(name);
  return m?.[1] ? m[1].toLowerCase() : '';
}

// ------------------------------------------------------------ lexicon

/** The cells of a Markdown table row, or null if the line is none. */
function tableCells(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  const cells: string[] = [];
  let cell = '';
  const inner = t.slice(1);
  for (let i = 0; i < inner.length; i++) {
    const c = inner.charAt(i);
    if (c === '\\' && inner[i + 1] === '|') { cell += '|'; i++; }
    else if (c === '|') { cells.push(cell.trim()); cell = ''; }
    else cell += c;
  }
  if (cell.trim()) cells.push(cell.trim());
  return cells;
}

/** A cell without the backticks a note may put around it. */
function unquoted(cell: string): string {
  const m = /^`([^`]*)`$/.exec(cell.trim());
  return m?.[1] !== undefined ? m[1].trim() : cell.trim();
}

/**
 * The lexicon of a note: a Markdown table with the columns written, spoken
 * and (optional) language, or lines like the listen player's lexicon.tsv:
 * `written<TAB>spoken[<TAB>lang]`. `#` starts a comment line; a spoken cell
 * of `=de` or `=en` (a language mark of the listen player) is no respelling.
 */
export function parseLexicon(text: string): LexiconEntry[] {
  const entries: LexiconEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const cells = tableCells(line) ?? (line.includes('\t') ? line.split('\t') : null);
    if (!cells || cells.length < 2) continue;
    const [written, spoken, lang] = cells.map(unquoted);
    if (!written || spoken === undefined || /^:?-{2,}:?$/.test(written)) continue;   // a table's separator row
    if (written.toLowerCase() === 'written' && spoken.toLowerCase() === 'spoken') continue;   // its header
    if (spoken === '=de' || spoken === '=en') continue;
    entries.push({ written, spoken, lang: lang ? languageOfVoice(lang) || null : null });
  }
  return entries;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces whole-word occurrences of the entries (longest first) in one pass, so a spoken form is never respelled again. */
function respell(text: string, entries: readonly LexiconEntry[], lang: string): string {
  const own = entries.filter((e) => e.lang === null || e.lang === lang)
    .sort((a, b) => b.written.length - a.written.length);
  if (own.length === 0) return text;
  const spoken = new Map<string, string>();
  for (const e of own) if (!spoken.has(e.written)) spoken.set(e.written, e.spoken);
  const alternatives = [...spoken.keys()].map(escapeRegExp).join('|');
  const words = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives})(?![\\p{L}\\p{N}_])`, 'gu');
  return text.replace(words, (m) => spoken.get(m) ?? m);
}

// ------------------------------------------------------------ circled numbers

/** `①` to `⑳`, `⓪`, `❶` to `❿`, `➀` to `➓` as digits, which the voice speaks as number words of its language. */
export function circledNumbers(text: string): string {
  return text.replace(/[⓪①-⑳❶-❿➀-➓]/gu, (c) => {
    const code = c.charCodeAt(0);
    if (c === '⓪') return '0';
    if (code >= 0x2460 && code <= 0x2473) return String(code - 0x2460 + 1);
    if (code >= 0x2776 && code <= 0x277f) return String(code - 0x2776 + 1);
    if (code >= 0x2780 && code <= 0x2789) return String(code - 0x2780 + 1);
    return String(code - 0x278a + 1);
  });
}

// ------------------------------------------------------------ dates and durations (light)

const MONTHS: Record<string, string[]> = {
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  hu: ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'],
};

const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** `25. Dezember 2026`, `December 25, 2026`, `2026. december 25.`; null for an impossible date. */
function dateWords(year: number, month: number, day: number, lang: string): string | null {
  const days = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const name = MONTHS[lang]?.[month - 1];
  if (year < 1 || days === undefined || name === undefined || day < 1 || day > days) return null;
  if (lang === 'de') return `${day}. ${name} ${year}`;
  if (lang === 'hu') return `${year}. ${name} ${day}.`;
  return `${name} ${day}, ${year}`;
}

/** `14 Uhr 39`, `14 Uhr`; `14 óra 39`, `14 óra`; English keeps `14:39`. */
function clockWords(hour: number, minutes: string, lang: string): string {
  const minute = parseInt(minutes, 10);
  if (lang === 'de') return minute === 0 ? `${hour} Uhr` : `${hour} Uhr ${minute}`;
  if (lang === 'hu') return minute === 0 ? `${hour} óra` : `${hour} óra ${minute}`;
  return `${hour}:${minutes}`;
}

const ISO_DATE_TIME = /(?<![\w.-])(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?(?:[+-]\d{2}:\d{2}|Z)?(?![\w-])/g;
const ISO_DATE = /(?<![\w.-])(\d{4})-(\d{2})-(\d{2})(?![\w-])/g;
const ISO_WEEK = /(?<![\w.-])(\d{4})-W(\d{2})(?![\w-])/g;
const CLOCK_DE = /(?<![\w:.])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s?Uhr)?(?![\d:])/g;
const CLOCK_HU = /(?<![\w:.])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s?(órakor|óra))?(?![\d:])/g;

/**
 * Dates, date-times, ISO weeks and clock times in the order the voice reads
 * naturally; the digits stay digits. An impossible date (`2026-13-40`) and a
 * date inside a file name (`2024-11-15_07-13-photo`) stay as written.
 */
export function lightDates(text: string, lang: string): string {
  if (lang !== 'de' && lang !== 'en' && lang !== 'hu') return text;
  const date = (y: string, m: string, d: string): string | null => dateWords(+y, +m, +d, lang);
  let s = text.replace(ISO_DATE_TIME, (all, y: string, mo: string, d: string, h: string, mi: string) => {
    const day = date(y, mo, d);
    if (day === null) return all;
    return `${day}${lang === 'de' ? ' um ' : lang === 'en' ? ', ' : ' '}${clockWords(+h, mi, lang)}`;
  });
  s = s.replace(ISO_DATE, (all, y: string, mo: string, d: string) => date(y, mo, d) ?? all);
  s = s.replace(ISO_WEEK, (_all, y: string, w: string) => lang === 'de' ? `Kalenderwoche ${+w} ${y}`
    : lang === 'en' ? `week ${+w} of ${y}` : `${y}. ${+w}. hét`);
  if (lang === 'de') s = s.replace(CLOCK_DE, (_all, h: string, mi: string) => clockWords(+h, mi, lang));
  if (lang === 'hu') {
    s = s.replace(CLOCK_HU, (_all, h: string, mi: string, suffix?: string) => suffix === 'órakor'
      ? (+mi === 0 ? `${+h} órakor` : `${+h} óra ${+mi} perckor`) : clockWords(+h, mi, lang));
  }
  return s;
}

/** The unit words by ISO letter and time part, singular first: [year, month, week, day, hour, minute, second]. */
const units = (words: [string, string][]): { one: string; many: string }[] => words.map(([one, many]) => ({ one, many }));

const UNITS: Record<string, { one: string; many: string }[]> = {
  de: units([['Jahr', 'Jahre'], ['Monat', 'Monate'], ['Woche', 'Wochen'], ['Tag', 'Tage'], ['Stunde', 'Stunden'],
    ['Minute', 'Minuten'], ['Sekunde', 'Sekunden']]),
  en: units([['year', 'years'], ['month', 'months'], ['week', 'weeks'], ['day', 'days'], ['hour', 'hours'],
    ['minute', 'minutes'], ['second', 'seconds']]),
  // Hungarian nouns stay singular after a number.
  hu: units([['év', 'év'], ['hónap', 'hónap'], ['hét', 'hét'], ['nap', 'nap'], ['óra', 'óra'], ['perc', 'perc'],
    ['másodperc', 'másodperc']]),
};

const DURATION = new RegExp('(?<![\\w.-])P(?=\\d|T\\d)'
  + '(?:(\\d+(?:[.,]\\d+)?)Y)?(?:(\\d+(?:[.,]\\d+)?)M)?(?:(\\d+(?:[.,]\\d+)?)W)?(?:(\\d+(?:[.,]\\d+)?)D)?'
  + '(?:T(?=\\d)(?:(\\d+(?:[.,]\\d+)?)H)?(?:(\\d+(?:[.,]\\d+)?)M)?(?:(\\d+(?:[.,]\\d+)?)S)?)?(?![\\w-])', 'g');

/** ISO 8601 durations as number and unit: `PT2H10M` is `2 Stunden 10 Minuten`, `P1.5D` is `1,5 Tage`. */
export function lightDurations(text: string, lang: string): string {
  const unitWords = UNITS[lang];
  if (!unitWords) return text;
  return text.replace(DURATION, (all: string, ...groups: unknown[]) => {
    const parts: string[] = [];
    for (let i = 0; i < unitWords.length; i++) {
      const value = groups[i];
      const unit = unitWords[i];
      if (typeof value !== 'string' || !unit) continue;
      const number = value.replace(',', '.');
      const shown = lang === 'en' ? number : number.replace('.', ',');
      parts.push(`${shown} ${parseFloat(number) === 1 ? unit.one : unit.many}`);
    }
    return parts.length ? parts.join(' ') : all;
  });
}

// ------------------------------------------------------------ minus, operators

/** The words of the operators in a language. */
interface OperatorWords {
  times: string;
  cross: string;
  plus: string;
  minus: string;
  divided: string;
  equals: string;
}

const OPERATOR_WORDS: Record<string, OperatorWords> = {
  de: { times: 'mal', cross: 'Kreuz', plus: 'plus', minus: 'minus', divided: 'durch', equals: 'gleich' },
  en: { times: 'times', cross: 'cross', plus: 'plus', minus: 'minus', divided: 'divided by', equals: 'equals' },
  hu: { times: 'szorozva', cross: 'kereszt', plus: 'plusz', minus: 'mínusz', divided: 'osztva', equals: 'egyenlő' },
};

const MINUS_SIGN = /(?<![\p{L}\p{N}])(?:[-−] ?|–)(?=\d)/gu;
const SIGN_BEFORE_WORD = /(?<![\p{L}\p{N}_\-−])[-−](?=\p{L})/gu;

/**
 * A minus sign before a number or at the start of a word is spoken `minus`:
 * `(1, 1, -2)` is `(1, 1, minus 2)`, `-e12` is `minus e12`, while ranges
 * (`3-5`), `x-2`, `--lang` and a prose dash (`– 5 Tage`) stay.
 */
export function minusWords(text: string, lang: string): string {
  const words = OPERATOR_WORDS[lang];
  if (!words) return text;
  return text.replace(MINUS_SIGN, `${words.minus} `).replace(SIGN_BEFORE_WORD, `${words.minus} `);
}

const PLUS_SIGN = /(?<![\p{L}\p{N}+])\+(?=\d)/gu;
const SPACED_OPERATOR = /(?<=(?<left>[\p{L}\p{N}\p{M})\]'′]))[ \t](?<op>[*·×+/÷=])[ \t](?=(?<right>[\p{L}\p{N}([\-−+√]))/gu;
const SPACED_MINUS = /(?<=(?:(?<![\p{L}\p{N}_])\p{L}[\p{N}\p{M}]*|[)\]]))[ \t][-−][ \t](?=(?:\p{L}[\p{N}\p{M}]*(?![\p{L}\p{N}_])|[([]))/gu;
const DIRECT_OPERATOR = /(?<=(?<left>(?<![\p{L}\p{N}_.,])(?:\p{N}+(?:[.,]\p{N}+)?|\p{L}[\p{N}\p{M}]*)|[)\]]))(?<op>[*·×+/÷=])(?=(?<right>\p{N}|\p{L}[\p{N}\p{M}]*(?![\p{L}_])|[([]))/gu;

/** The spoken word of an operator; `×` between two numbers is plain multiplication. */
function operatorWord(op: string, left: string, right: string, words: OperatorWords): string {
  if (op === '×' && /\p{N}$/u.test(left) && /^\p{N}/u.test(right)) return words.times;
  switch (op) {
    case '*': case '·': return words.times;
    case '×': return words.cross;
    case '+': return words.plus;
    case '/': case '÷': return words.divided;
    default: return words.equals;
  }
}

/**
 * Arithmetic operators between operands as words: `a * b` is `a times b`,
 * `θ/2` is `θ divided by 2`. An operator counts with a blank on both sides
 * between operands, or directly between numbers or single letters
 * (`2*3`, `θ/2`, `e12·e2`); a `-` only spaced between single letters or
 * brackets. Doubled or combined signs (`C++`, `==`, `+=`, `**`), globs
 * (`*.md`), list bullets and word pairs (`und/oder`, `km/h`) stay.
 */
export function operatorWords(text: string, lang: string): string {
  const words = OPERATOR_WORDS[lang];
  if (!words) return text;
  const replaceOperator = (...args: unknown[]): string => {
    const groups = args[args.length - 1] as { left?: string; op: string; right?: string };
    return ` ${operatorWord(groups.op, groups.left ?? '', groups.right ?? '', words)} `;
  };
  let s = text.replace(PLUS_SIGN, `${words.plus} `);
  s = s.replace(SPACED_OPERATOR, replaceOperator);
  s = s.replace(SPACED_MINUS, ` ${words.minus} `);
  return s.replace(DIRECT_OPERATOR, replaceOperator);
}

// ------------------------------------------------------------ the rest

const BLADE_INDEX = /(?<![\p{L}\p{N}_.,])(?<letter>\p{Ll})(?<digits>\p{N}{2,})(?![\p{L}\p{N}_]|[.,]\p{N})/gu;

/** The index digits of a basis blade one by one: `e12` is `e 1 2`; `e1`, `I381` and `mp3` stay. */
export function bladeIndices(text: string): string {
  return text.replace(BLADE_INDEX, (_all, letter: string, digits: string) => `${letter} ${[...digits].join(' ')}`);
}

/** Inside a word (letters on both sides) `.`, `-`, `_` and `/` become a blank: `listen-notes` is `listen notes`. */
export function wordSeparators(text: string): string {
  return text.replace(/(?<=\p{L})[._/-](?=\p{L})/gu, ' ');
}

const decimalSeparators = new Map<string, string>();

/** The decimal separator the language writes, from the browser's own locale data; a point if unknown. */
export function decimalSeparator(lang: string): string {
  let separator = decimalSeparators.get(lang);
  if (separator === undefined) {
    try {
      separator = new Intl.NumberFormat(lang).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
    } catch {
      separator = '.';   // an empty or unknown language
    }
    decimalSeparators.set(lang, separator);
  }
  return separator;
}

const DECIMAL_POINT = /(?<![\p{L}\p{N}_.,])(\d+)\.(\d+)(?![\p{L}\p{N}_]|[.,]\p{N})/gu;

/**
 * `3.14` as `3,14` when the language writes a decimal comma. Not touched:
 * version numbers, IPs and other dotted chains (`1.5.0`), dates (`27.10.`,
 * `2026.`), and three decimals (`1.000`, a thousand in German).
 */
export function decimalComma(text: string, lang: string): string {
  if (decimalSeparator(lang) !== ',') return text;
  return text.replace(DECIMAL_POINT, (all, whole: string, fraction: string, offset: number, source: string) => {
    if (fraction.length === 3) return all;
    const next = source.slice(offset + all.length, offset + all.length + 1);
    if (next === '.' && +whole >= 1 && +whole <= 31 && fraction.length <= 2 && +fraction >= 1 && +fraction <= 12) return all;   // 27.10.
    return `${whole},${fraction}`;
  });
}

const END_PUNCTUATION = '.!?…';

/**
 * The text the voice is given for `written`, a sentence of the note, in
 * `lang`, the language of the voice (`de`, `en`, `hu`, ...).
 */
export function spokenText(written: string, lang: string, options: SpokenOptions = {}): string {
  const language = languageOfVoice(lang);
  let text = mathAsWords(written, language);
  text = circledNumbers(text);
  text = lightDurations(lightDates(text, language), language);
  text = minusWords(text, language);
  text = respell(text, options.lexicon ?? [], language);
  text = text.replace(/`/g, '');
  text = operatorWords(text, language);
  text = bladeIndices(text);
  text = splitJoinedWords(text);
  text = wordSeparators(text);
  text = decimalComma(text, language);
  if (options.heading) {
    text = text.trimEnd();
    if (text && !END_PUNCTUATION.includes(text.slice(-1))) text += '.';
  }
  return text;
}
