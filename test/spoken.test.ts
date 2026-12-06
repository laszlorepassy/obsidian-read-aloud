// The text handed to the voice; cases ported from the listen player of
// SpocWeb.Capture (SpokenTextTests), adapted to this plugin's rules.
import test from 'node:test';
import assert from 'node:assert';
import {
  spokenText, parseLexicon, languageOfVoice, decimalComma, decimalSeparator,
} from '../src/spoken.ts';
import type { LexiconEntry } from '../src/spoken.ts';
import { segment } from '../src/segmenter.ts';

const lexicon: LexiconEntry[] = [
  { written: 'Build', spoken: 'Bild', lang: 'de' },
  { written: 'Pull Request', spoken: 'Pull Rikwest', lang: null },
  { written: 'Pull', spoken: 'Pull', lang: null },
  { written: 'Thread', spoken: 'Thret', lang: 'de' },
];

/** [written, language, spoken] */
type Case = [string, string, string];

function check(title: string, cases: Case[], options: { lexicon?: LexiconEntry[]; heading?: boolean } = {}): void {
  test(title, () => {
    for (const [written, lang, expected] of cases) {
      assert.strictEqual(spokenText(written, lang, options), expected, `${lang}: ${written}`);
    }
  });
}

test('the language of a voice', () => {
  assert.strictEqual(languageOfVoice('de_DE-thorsten-medium'), 'de');
  assert.strictEqual(languageOfVoice('C:\\Users\\x\\piper-voices\\hu_HU-anna-medium.onnx'), 'hu');
  assert.strictEqual(languageOfVoice('/home/x/en_US-amy-low.onnx'), 'en');
  assert.strictEqual(languageOfVoice('de-DE-KatjaNeural'), 'de');
  assert.strictEqual(languageOfVoice('hu-HU-NoemiNeural'), 'hu');
  assert.strictEqual(languageOfVoice(null), '');
  assert.strictEqual(languageOfVoice('/voices/custom.onnx'), '');
});

check('the lexicon: longest first, whole words, own language', [
  ['Das ist ein Pull Request für den Build.', 'de', 'Das ist ein Pull Rikwest für den Bild.'],
  ['The Build is green.', 'en', 'The Build is green.'],
  ['Der Builder und Rebuild bleiben.', 'de', 'Der Builder und Rebuild bleiben.'],
  ['Der Thread läuft.', 'de', 'Der Thret läuft.'],
], { lexicon });

test('a lexicon note: table, TSV, comments, language', () => {
  const table = [
    '# My words', '',
    '| written | spoken | lang |', '|---|---|---|',
    '| Build | Bild | de |', '| `API` | ei pi ei | |', '| Pull Request | Pull Rikwest | |',
    '| a \\| b | a oder b | |', '| Capture | =en | de |',
  ].join('\n');
  assert.deepStrictEqual(parseLexicon(table), [
    { written: 'Build', spoken: 'Bild', lang: 'de' },
    { written: 'API', spoken: 'ei pi ei', lang: null },
    { written: 'Pull Request', spoken: 'Pull Rikwest', lang: null },
    { written: 'a | b', spoken: 'a oder b', lang: null },
  ]);
  const tsv = '# written\tspoken\tlang\nBuild\tBild\tde\n\nPull Request\tPull Rikwest\nbroken line\nPull\tPull\t\n';
  assert.deepStrictEqual(parseLexicon(tsv).map((e) => [e.written, e.spoken, e.lang]), [
    ['Build', 'Bild', 'de'], ['Pull Request', 'Pull Rikwest', null], ['Pull', 'Pull', null],
  ]);
  assert.deepStrictEqual(parseLexicon(''), []);
});

check('code-style words are split, numbers and acronyms stay', [
  ['`SpocWeb.Capture` schreibt `listen-notes`.', 'de', 'Spoc Web Capture schreibt listen notes.'],
  ['Die Klasse MarksSink nutzt snake_case und a/b.', 'de', 'Die Klasse Marks Sink nutzt snake case und a durch b.'],
  ['Version 4.2 mit 3,5 % und die API, z. B. heute. Ende.', 'en', 'Version 4.2 mit 3,5 % und die API, z. B. heute. Ende.'],
  ['GmbH, kWh, iPhone und H2O', 'de', 'GmbH, kWh, iPhone und H2O'],
]);

check('circled numbers become digits', [
  ['Schritt ① und Schritt ②, dann ⑳.', 'de', 'Schritt 1 und Schritt 2, dann 20.'],
  ['Step ❶, ➀ and ➓ from ⓪.', 'en', 'Step 1, 1 and 10 from 0.'],
]);

check('a minus sign is spoken, ranges and prose dashes stay', [
  ['The numbers are (1, 1, -2).', 'en', 'The numbers are (1, 1, minus 2).'],
  ['x + y - 2 = 0 and −0.5 metres', 'en', 'x plus y minus 2 equals 0 and minus 0.5 metres'],
  ['Seiten 3-5, Typ x-2 und Dauer – 5 Tage.', 'de', 'Seiten 3-5, Typ x-2 und Dauer – 5 Tage.'],
  ['Temperatur –3 Grad.', 'de', 'Temperatur minus 3 Grad.'],
  ['Hőmérséklet -3 fok.', 'hu', 'Hőmérséklet mínusz 3 fok.'],
  ['Temperature -3 degrees.', 'fr', 'Temperature -3 degrees.'],
]);

check('operators are spoken in German, English and Hungarian', [
  ['a * b = c', 'en', 'a times b equals c'],
  ['a * b = c', 'de', 'a mal b gleich c'],
  ['a * b = c', 'hu', 'a szorozva b egyenlő c'],
  ['2*3 und 6/2', 'de', '2 mal 3 und 6 durch 2'],
  ['a turn by θ/2 and e12·e2', 'en', 'a turn by θ divided by 2 and e 1 2 times e2'],
  ['e2 e1 = -e12: the other order turns the other way.', 'en', 'e2 e1 equals minus e 1 2: the other order turns the other way.'],
  ['-e12 e2 = -e1 und (-b), -lang', 'de', 'minus e 1 2 e2 gleich minus e1 und (minus b), minus lang'],
  ['--lang=de, e-mail, x-y, I381, mp3, e123', 'en', '--lang=de, e mail, x y, I381, mp 3, e 1 2 3'],
  ['a · b + a ^ b', 'en', 'a times b plus a ^ b'],
  ['a × b, 2 × 3', 'en', 'a cross b, 2 times 3'],
  ['a × b, 2 × 3', 'de', 'a Kreuz b, 2 mal 3'],
  ['a × b, 2 × 3', 'hu', 'a kereszt b, 2 szorozva 3'],
  ['x + y - z und 8 ÷ 4', 'de', 'x plus y minus z und 8 durch 4'],
  ['x + y - z és 8 ÷ 4', 'hu', 'x plusz y mínusz z és 8 osztva 4'],
  ['u² = -1, 0, +1', 'en', 'u² equals minus 1, 0, plus 1'],
  ['C++, *.md, und/oder, km/h, x += 1, a == b, gut - sehr gut', 'de', 'C++, *.md, und oder, km h, x += 1, a == b, gut - sehr gut'],
  ['* Punkt eins', 'de', '* Punkt eins'],
  ['a * b = c', 'fr', 'a * b = c'],
]);

check('formulas become words', [
  ['Then $a * b = \\sin(x)$ holds.', 'en', 'Then a times b equals sine(x) holds.'],
  ['Dann gilt $a * b = \\cos(x)$.', 'de', 'Dann gilt a mal b gleich Kosinus(x).'],
  ['$\\sin \\cos \\tan \\cot \\sec \\csc$ and $\\exp \\ln \\log \\lg$', 'en',
    'sine cosine tangent cotangent secant cosecant and exponential natural log log log base ten'],
  ['$\\sin \\cos \\tan \\exp \\ln \\log \\det$', 'de', 'Sinus Kosinus Tangens Exponentialfunktion natürlicher Logarithmus Logarithmus Determinante'],
  ['$\\arcsin x \\arccos x \\arctan x \\sinh x \\lim \\min \\max \\arg$', 'en',
    'arc sine x arc cosine x arc tangent x hyperbolic sine x limit minimum maximum argument'],
  ['$$\\LARGE k L = (n - 1/2) π $$', 'en', 'k L equals (n minus 1 divided by 2) π'],
  ['$$\\Huge x $$ und $\\tiny y$', 'de', 'x und y'],
  ['Das kostet $5 und $10 heute.', 'de', 'Das kostet $5 und $10 heute.'],
  ['It costs \\$5 or $ 6 $ today.', 'en', 'It costs \\$5 or $ 6 $ today.'],
  ['Use `$x$` and `\\cos`.', 'en', 'Use $x$ and \\cos.'],
  ['$\\frac{a}{b} + \\sqrt{x}$', 'en', 'a over b plus square root of x'],
  ['$\\frac{a}{b} + \\sqrt[3]{x}$', 'de', 'a durch b plus dritte Wurzel aus x'],
  ['$x^2 + y_{i}^{n}$', 'en', 'x squared plus y sub i to the power of n'],
  ['$x^2 + y_{i}^{n}$', 'de', 'x hoch 2 plus y Index i hoch n'],
  ['$\\sum_{i=1}^{n} i$', 'en', 'sum from i equals 1 to n i'],
  ['$2\\pi r = \\omega$ and $\\partial u$, $\\Delta t$', 'en', '2 π r equals ω and ∂ u, Δ t'],
  ['$x \\le y \\neq z \\approx \\infty \\pm 1$', 'en', 'x less than or equal to y not equal to z approximately infinity plus or minus 1'],
  ['$x ≤ y ≠ z ≈ ∞ ± 1$', 'en', 'x less than or equal to y not equal to z approximately infinity plus or minus 1'],
  ['$a ⋅ b$, $x ↦ 2 x$ und $ϕ∈ℝ$', 'de', 'a mal b, x wird abgebildet auf 2 x und φ in ℝ'],
  ['$r > 0$, $a \\lt b$ und $x … y$', 'de', 'r größer als 0, a kleiner als b und x und so weiter y'],
  ['$\\lvert v \\rvert$ and $∣ v ∣$ and $⟨ x, y ⟩$', 'en', 'v and v and x, y'],
  ['$∑_{i=1}^{n} i$', 'en', 'sum from i equals 1 to n i'],
  ['$\\left(a \\cdot b\\right) \\,\\text{ mal } \\foo$', 'de', '(a mal b) mal foo'],
  ["$ω = √(9.81 / 2.45)$ and $y'' = -ω² y$", 'en', "ω equals √(9.81 divided by 2.45) and y'' equals minus ω² y"],
  ['Offen $$ bleibt und $x', 'de', 'Offen $$ bleibt und $x'],
]);

check('formulas in Hungarian (unverified words) and in other languages', [
  ['$\\frac{a}{b} + \\sqrt{x}$', 'hu', 'a per b plusz négyzetgyök x'],
  ['$x^2 + y_{i}^{n} \\le \\infty$', 'hu', 'x négyzet plusz y index i hatvány n kisebb vagy egyenlő végtelen'],
  ['$\\sum_{i=1}^{n} \\sin x$', 'hu', 'összeg alsó határ i egyenlő 1 felső határ n szinusz x'],
  ['$\\frac{a}{b} \\le x^2 \\to \\infty$', 'fr', 'a / b ≤ x ^ 2 → ∞'],
  ['$\\sin x \\foo$', 'fr', 'sin x foo'],
]);

check('dates and times in the order the voice reads them', [
  ['Am 2026-12-25 um 14:39 Uhr.', 'de', 'Am 25. Dezember 2026 um 14 Uhr 39.'],
  ['Um 14:00 beginnt es.', 'de', 'Um 14 Uhr beginnt es.'],
  ['Woche 2025-W37.', 'de', 'Woche Kalenderwoche 37 2025.'],
  ['Termin 2026-12-25T14:39.', 'de', 'Termin 25. Dezember 2026 um 14 Uhr 39.'],
  ['Am 2026-13-40 und 2024-11-15_07-13-photo bleibt.', 'de', 'Am 2026-13-40 und 2024-11-15_07-13-photo bleibt.'],
  ['On 2026-12-25 at 14:39, week 2025-W37.', 'en', 'On December 25, 2026 at 14:39, week week 37 of 2025.'],
  ['2026-12-25T14:39', 'en', 'December 25, 2026, 14:39'],
  ['2026-12-25 14:39 és 2025-W37, 14:00-kor', 'hu', '2026. december 25. 14 óra 39 és 2025. 37. hét, 14 óra kor'],
  ['2026-12-25', 'fr', '2026-12-25'],
  ['2028-02-29 und 2027-02-29', 'de', '29. Februar 2028 und 2027-02-29'],
]);

check('durations are read as number and unit', [
  ['Dauer PT2H10M, danach P1.5D und PT1H.', 'de', 'Dauer 2 Stunden 10 Minuten, danach 1,5 Tage und 1 Stunde.'],
  ['PT2H10M and PT1M, P2W', 'en', '2 hours 10 minutes and 1 minute, 2 weeks'],
  ['PT2H10M, P1,5D', 'hu', '2 óra 10 perc, 1,5 nap'],
  ['PT2H10M', 'fr', 'PT 2H 10M'],   // not a duration here; the joined letters and digits are split
]);

test('decimal comma where the language writes one', () => {
  assert.strictEqual(decimalSeparator('de'), ',');
  assert.strictEqual(decimalSeparator('hu'), ',');
  assert.strictEqual(decimalSeparator('fr'), ',');
  assert.strictEqual(decimalSeparator('en'), '.');
  assert.strictEqual(decimalSeparator(''), '.');
  for (const [written, lang, expected] of [
    ['Pi ist 3.14 und 0.5.', 'de', 'Pi ist 3,14 und 0,5.'],
    ['Pi értéke 3.14.', 'hu', 'Pi értéke 3,14.'],
    ['Pi is 3.14.', 'en', 'Pi is 3.14.'],
    ['Version 1.5.0, IP 192.168.1.1, am 27.10. und 2026.', 'de', 'Version 1.5.0, IP 192.168.1.1, am 27.10. und 2026.'],
    ['Am 27.10.2026 und 1.000 Euro, v2.5 und 3.5%', 'de', 'Am 27.10.2026 und 1.000 Euro, v2.5 und 3,5%'],
    ['2026. 12. 25. és 2026.12.25. dátum', 'hu', '2026. 12. 25. és 2026.12.25. dátum'],
    ['Ende 4.2.', 'de', 'Ende 4.2.'],   // looks like a date, the 4th of February
  ] as Case[]) {
    assert.strictEqual(decimalComma(written, lang), expected, `${lang}: ${written}`);
  }
  assert.strictEqual(spokenText('Mit 3.14 mal 2.5 und 1.5.0', 'de'), 'Mit 3,14 mal 2,5 und 1.5.0');
});

check('a heading without end punctuation gets a full stop', [
  ['Der Player', 'de', 'Der Player.'],
  ['Zum Schluss!', 'de', 'Zum Schluss!'],
  ['Wie geht es?', 'de', 'Wie geht es?'],
], { heading: true });

test('the sentence text stays, what is spoken keeps the formula', () => {
  const src = '# Titel\n\nEs gilt $x^2 = 4$ und 2026-12-25.\n';
  const [heading, sentence] = segment(src);
  assert.ok(heading && sentence);
  assert.strictEqual(heading.heading, true);
  assert.strictEqual(sentence.heading, false);
  assert.strictEqual(sentence.text, 'Es gilt x^2 = 4 und 2026-12-25.');
  assert.strictEqual(sentence.spoken, 'Es gilt $x^2 = 4$ und 2026-12-25.');
  assert.strictEqual(spokenText(sentence.spoken, 'de_DE-thorsten-medium'),
    'Es gilt x hoch 2 gleich 4 und 25. Dezember 2026.');
  assert.strictEqual(spokenText(heading.spoken, 'de', { heading: heading.heading }), 'Titel.');
});

test('a formula with markup characters is kept whole until spoken', () => {
  const [s] = segment('Das ist $a_1 * b_2$ und *wichtig*.');
  assert.ok(s);
  assert.strictEqual(s.spoken, 'Das ist $a_1 * b_2$ und wichtig.');
  assert.strictEqual(spokenText(s.spoken, 'en'), 'Das ist a sub 1 times b sub 2 und wichtig.');
});
