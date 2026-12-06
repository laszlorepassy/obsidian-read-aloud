/**
 * LaTeX formulas as words, for the voice. A port of the listen player's
 * SpokenMath (SpocWeb.Capture): the `$` delimiters, size commands and braces
 * are not spoken, function and symbol commands become words of the voice's
 * language (German, English or Hungarian), Unicode symbols stay as they are.
 * Any other language keeps the symbols (≤, ∞, √, ^) and the names of the
 * commands it does not know.
 *
 * The Hungarian words are a first proposal, not yet checked by a native speaker.
 */

/** The start and exclusive end of a formula in a text, delimiters included. */
export interface Span {
  start: number;
  end: number;
}

/**
 * The formulas of `text`: `$...$` and `$$...$$`. A single `$` opens only when
 * no blank follows and closes at the next `$` with no blank before it on the
 * same line, so a price (`costs $5 and $10`) is prose. `\$` and the inside of
 * backticks are never delimiters; a `$$` block may span lines.
 */
export function mathSpans(text: string): Span[] {
  const spans: Span[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') {
      const close = text.indexOf('`', i + 1);
      i = close < 0 ? i + 1 : close + 1;
      continue;
    }
    if (c !== '$') { i++; continue; }
    if (text[i + 1] === '$') {
      const close = text.indexOf('$$', i + 2);
      if (close >= 0) {
        spans.push({ start: i, end: close + 2 });
        i = close + 2;
      } else {
        i += 2;
      }
      continue;
    }
    const end = inlineEnd(text, i);
    if (end > 0) {
      spans.push({ start: i, end });
      i = end;
    } else {
      i++;
    }
  }
  return spans;
}

/** The exclusive end of the inline formula opened at `open`, or -1 if it is none. */
function inlineEnd(text: string, open: number): number {
  if (open + 1 >= text.length || /\s/.test(text.charAt(open + 1))) return -1;
  for (let j = open + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\n') return -1;
    if (c === '\\') j++;
    else if (c === '$' && !/\s/.test(text.charAt(j - 1))) return j + 1;
  }
  return -1;
}

/** The words a language has for the structure of a formula. */
interface MathWords {
  functions: Record<string, string>;
  symbols: Record<string, string>;
  over: string;
  squareRoot: string;
  cubeRoot: string;
  root: (order: string) => string;
  squared: string;
  cubed: string;
  /** English and Hungarian say "x squared": the word stands alone, the 2 is not repeated. */
  shortPowers: boolean;
  power: string;
  sub: string;
  prime: string;
  degrees: string;
  from: string;
  to: string;
  limit: string;
}

type Triple = [en: string, de: string, hu: string];

const FUNCTIONS: Record<string, Triple> = {
  sin: ['sine', 'Sinus', 'szinusz'], cos: ['cosine', 'Kosinus', 'koszinusz'],
  tan: ['tangent', 'Tangens', 'tangens'], cot: ['cotangent', 'Kotangens', 'kotangens'],
  sec: ['secant', 'Sekans', 'szekáns'], csc: ['cosecant', 'Kosekans', 'koszekáns'],
  arcsin: ['arc sine', 'Arkussinus', 'arkusz szinusz'], arccos: ['arc cosine', 'Arkuskosinus', 'arkusz koszinusz'],
  arctan: ['arc tangent', 'Arkustangens', 'arkusz tangens'],
  sinh: ['hyperbolic sine', 'Sinus hyperbolicus', 'szinusz hiperbolikusz'],
  cosh: ['hyperbolic cosine', 'Kosinus hyperbolicus', 'koszinusz hiperbolikusz'],
  tanh: ['hyperbolic tangent', 'Tangens hyperbolicus', 'tangens hiperbolikusz'],
  coth: ['hyperbolic cotangent', 'Kotangens hyperbolicus', 'kotangens hiperbolikusz'],
  exp: ['exponential', 'Exponentialfunktion', 'exponenciális'],
  ln: ['natural log', 'natürlicher Logarithmus', 'természetes logaritmus'],
  log: ['log', 'Logarithmus', 'logaritmus'], lg: ['log base ten', 'dekadischer Logarithmus', 'tízes alapú logaritmus'],
  det: ['determinant', 'Determinante', 'determináns'], lim: ['limit', 'Limes', 'limesz'],
  min: ['minimum', 'Minimum', 'minimum'], max: ['maximum', 'Maximum', 'maximum'],
  arg: ['argument', 'Argument', 'argumentum'],
};

const SYMBOLS: Record<string, Triple> = {
  pm: ['plus or minus', 'plus minus', 'plusz mínusz'], mp: ['minus or plus', 'minus plus', 'mínusz plusz'],
  le: ['less than or equal to', 'kleiner gleich', 'kisebb vagy egyenlő'],
  leq: ['less than or equal to', 'kleiner gleich', 'kisebb vagy egyenlő'],
  ge: ['greater than or equal to', 'größer gleich', 'nagyobb vagy egyenlő'],
  geq: ['greater than or equal to', 'größer gleich', 'nagyobb vagy egyenlő'],
  gt: ['greater than', 'größer als', 'nagyobb mint'], lt: ['less than', 'kleiner als', 'kisebb mint'],
  ll: ['much less than', 'viel kleiner als', 'sokkal kisebb mint'],
  gg: ['much greater than', 'viel größer als', 'sokkal nagyobb mint'],
  ne: ['not equal to', 'ungleich', 'nem egyenlő'], neq: ['not equal to', 'ungleich', 'nem egyenlő'],
  approx: ['approximately', 'ungefähr', 'körülbelül'],
  sim: ['similar to', 'ähnlich zu', 'hasonló'], equiv: ['equivalent to', 'äquivalent zu', 'ekvivalens'],
  propto: ['proportional to', 'proportional zu', 'arányos'],
  infty: ['infinity', 'unendlich', 'végtelen'], to: ['to', 'gegen', 'tart'], rightarrow: ['to', 'gegen', 'tart'],
  Rightarrow: ['implies', 'daraus folgt', 'ebből következik'], implies: ['implies', 'daraus folgt', 'ebből következik'],
  iff: ['if and only if', 'genau dann wenn', 'akkor és csak akkor'],
  in: ['in', 'in', 'eleme'], notin: ['not in', 'nicht in', 'nem eleme'],
  subset: ['subset of', 'Teilmenge von', 'részhalmaza'],
  subseteq: ['subset of or equal to', 'Teilmenge oder gleich', 'részhalmaza vagy egyenlő'],
  mapsto: ['maps to', 'wird abgebildet auf', 'leképezés'],
  cup: ['union', 'Vereinigung', 'unió'], cap: ['intersection', 'Schnitt', 'metszet'],
  forall: ['for all', 'für alle', 'minden'], exists: ['there exists', 'es existiert', 'létezik'],
  sum: ['sum', 'Summe', 'összeg'], prod: ['product', 'Produkt', 'szorzat'], int: ['integral', 'Integral', 'integrál'],
  oint: ['contour integral', 'Kurvenintegral', 'görbe menti integrál'],
  ldots: ['and so on', 'und so weiter', 'és így tovább'], cdots: ['and so on', 'und so weiter', 'és így tovább'],
  dots: ['and so on', 'und so weiter', 'és így tovább'], prime: ['prime', 'Strich', 'vessző'],
};

/** What a language without words keeps of a symbol command: the symbol itself. */
const SYMBOL_CHARS: Record<string, string> = {
  pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', gt: '>', lt: '<', ll: '≪', gg: '≫', ne: '≠', neq: '≠',
  approx: '≈', sim: '∼', equiv: '≡', propto: '∝', infty: '∞', to: '→', rightarrow: '→', Rightarrow: '⇒',
  implies: '⇒', iff: '⇔', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', mapsto: '↦', cup: '∪', cap: '∩',
  forall: '∀', exists: '∃', sum: '∑', prod: '∏', int: '∫', oint: '∮', ldots: '…', cdots: '⋯', dots: '…', prime: '′',
};

/** Commands that are one Unicode symbol, read as the symbol is read without LaTeX. */
const UNICODE: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
  rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  partial: '∂', nabla: '∇', ell: 'ℓ', cdot: '·', times: '×',
  '⋅': '·', 'ϕ': 'φ', 'ϵ': 'ε',
};

/** Unicode symbols spoken as the words of their command, so `$x ≤ y$` sounds like `$x \le y$`. */
const UNICODE_COMMANDS: Record<string, string> = {
  '>': 'gt', '<': 'lt', '±': 'pm', '∓': 'mp', '≤': 'le', '≥': 'ge', '≪': 'll', '≫': 'gg', '≠': 'ne', '≈': 'approx',
  '∼': 'sim', '≡': 'equiv', '∝': 'propto', '∞': 'infty', '→': 'to', '⇒': 'Rightarrow', '⇔': 'iff', '∈': 'in',
  '∉': 'notin', '⊂': 'subset', '⊆': 'subseteq', '↦': 'mapsto', '∪': 'cup', '∩': 'cap', '∀': 'forall', '∃': 'exists',
  '∑': 'sum', '∏': 'prod', '∫': 'int', '∮': 'oint', '…': 'ldots', '⋯': 'cdots', '′': 'prime',
};

function table(source: Record<string, Triple>, index: 0 | 1 | 2): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, words] of Object.entries(source)) result[name] = words[index];
  return result;
}

const ENGLISH: MathWords = {
  functions: table(FUNCTIONS, 0), symbols: table(SYMBOLS, 0), over: 'over',
  squareRoot: 'square root of', cubeRoot: 'cube root of', root: (n) => `root of order ${n} of`,
  squared: 'squared', cubed: 'cubed', shortPowers: true, power: 'to the power of', sub: 'sub', prime: 'prime',
  degrees: 'degrees', from: 'from', to: 'to', limit: 'for',
};

const GERMAN: MathWords = {
  functions: table(FUNCTIONS, 1), symbols: table(SYMBOLS, 1), over: 'durch',
  squareRoot: 'Wurzel aus', cubeRoot: 'dritte Wurzel aus', root: (n) => `Wurzel ${n}-ter Ordnung aus`,
  squared: 'hoch', cubed: 'hoch', shortPowers: false, power: 'hoch', sub: 'Index', prime: 'Strich',
  degrees: 'Grad', from: 'von', to: 'bis', limit: 'für',
};

const HUNGARIAN: MathWords = {
  functions: table(FUNCTIONS, 2), symbols: table(SYMBOLS, 2), over: 'per',
  squareRoot: 'négyzetgyök', cubeRoot: 'köbgyök', root: (n) => `${n}-edik gyök`,
  squared: 'négyzet', cubed: 'köb', shortPowers: true, power: 'hatvány', sub: 'index', prime: 'vessző',
  degrees: 'fok', from: 'alsó határ', to: 'felső határ', limit: 'ha',
};

/** The words of a two-letter language, or null where formulas keep their symbols. */
function wordsOf(lang: string): MathWords | null {
  switch (lang) {
    case 'de': return GERMAN;
    case 'en': return ENGLISH;
    case 'hu': return HUNGARIAN;
    default: return null;
  }
}

type Limits = 'none' | 'sum' | 'lim';

/** What is being written, and the limits mode (after a sum, a product, an integral or a limit). */
interface State {
  words: MathWords | null;
  limits: Limits;
}

const COLLAPSE = /\s+/g;

/** The spoken form of the LaTeX `latex` (no delimiters), blanks collapsed. */
function speak(latex: string, words: MathWords | null): string {
  const out = { text: '' };
  convert(latex, { words, limits: 'none' }, out);
  return out.text.replace(COLLAPSE, ' ').trim();
}

function convert(s: string, st: State, out: { text: string }): void {
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    if (c === '\\') {
      i = command(s, i, st, out);
      continue;
    }
    if (c === '{' || c === '}') {
      i++;
      continue;
    }
    if (c === '^' || c === '_') {
      i++;
      const [argument, next] = argumentAt(s, i);
      i = next;
      script(argument, c === '^', st, out);
      continue;
    }
    if (c === '~' || c === '&' || c === '∣' || c === '⟨' || c === '⟩') {
      out.text += ' ';
      i++;
      continue;
    }
    const named = UNICODE_COMMANDS[c];
    if (named !== undefined) {
      // `≤` as `\le` (formulas written with Unicode)
      pad(out, word(named, st), s, i + 1);
      i++;
      continue;
    }
    out.text += UNICODE[c] ?? c;
    if (!/\s/.test(c)) st.limits = 'none';
    i++;
  }
}

/** A superscript or subscript: squared, to the power of, sub; after a sum, product or integral from and to. */
function script(argument: string, up: boolean, st: State, out: { text: string }): void {
  const { words: w } = st;
  const spoken = speak(argument, w);
  if (!spoken) return;
  if (!w) {
    out.text += ` ${up ? '^' : '_'} ${spoken} `;
    return;
  }
  const a = argument.trim();
  const plain = a === '\\prime' || a === "'" || a === '\\circ';
  const short = w.shortPowers && st.limits === 'none' && up && (a === '2' || a === '3');
  let prefix: string;
  if (up && st.limits === 'none' && a === '2') prefix = w.squared;
  else if (up && st.limits === 'none' && a === '3') prefix = w.cubed;
  else if (up && (a === '\\prime' || a === "'")) prefix = w.prime;
  else if (up && a === '\\circ') prefix = w.degrees;
  else if (up && st.limits === 'sum') prefix = w.to;
  else if (!up && st.limits === 'sum') prefix = w.from;
  else if (!up && st.limits === 'lim') prefix = w.limit;
  else if (up) prefix = w.power;
  else prefix = w.sub;
  out.text += ` ${prefix} `;
  if (!plain && !short) out.text += `${spoken} `;
}

/** The argument at `i`: a braced group, one command (`\pi`) or one character, and the index behind it. */
function argumentAt(s: string, from: number): [string, number] {
  let i = from;
  while (i < s.length && s[i] === ' ') i++;
  if (i >= s.length) return ['', i];
  if (s[i] === '{') {
    let depth = 0;
    const start = i + 1;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (c === '\\') {
        j++;
      } else if (c === '{') {
        depth++;
      } else if (c === '}' && --depth === 0) {
        return [s.slice(start, j), j + 1];
      }
    }
    return [s.slice(start), s.length];
  }
  if (s[i] === '\\') {
    let j = i + 1;
    if (j < s.length && /[A-Za-z]/.test(s.charAt(j))) {
      while (j < s.length && /[A-Za-z]/.test(s.charAt(j))) j++;
    } else if (j < s.length) {
      j++;
    }
    return [s.slice(i, j), j];
  }
  return [s.charAt(i), i + 1];
}

const SIZES = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge',
  'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits']);
const FENCES = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr']);
const READ_ARGUMENT = new Set(['text', 'textbf', 'textit', 'mathrm', 'mathbf', 'mathit', 'mathcal', 'mathbb', 'mathsf',
  'operatorname', 'mbox', 'boldsymbol', 'vec', 'hat', 'bar', 'tilde', 'overline', 'underline']);

/** Speaks the command at `at` (a backslash) into `out`; returns the index behind it and its arguments. */
function command(s: string, at: number, st: State, out: { text: string }): number {
  const j = at + 1;
  if (j >= s.length) return j;
  const first = s.charAt(j);
  if (!/[A-Za-z]/.test(first)) {
    if (',;:! \\>'.includes(first)) out.text += ' ';
    else if (!'{}|'.includes(first)) out.text += first;   // \% \$ \& \_ \#
    return j + 1;
  }
  let k = j;
  while (k < s.length && /[A-Za-z]/.test(s.charAt(k))) k++;
  const name = s.slice(j, k);
  if (SIZES.has(name)) return k;
  if (FENCES.has(name)) return s[k] === '.' ? k + 1 : k;
  if (name === 'lvert' || name === 'rvert' || name === 'vert' || name === 'langle' || name === 'rangle'
    || name === 'quad' || name === 'qquad') {
    out.text += ' ';   // bars and angles are not spoken, as parentheses are not
    return k;
  }
  if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
    const [a, afterA] = argumentAt(s, k);
    const [b, afterB] = argumentAt(s, afterA);
    const over = st.words ? ` ${st.words.over} ` : ' / ';
    out.text += ` ${speak(a, st.words)}${over}${speak(b, st.words)} `;
    return afterB;
  }
  if (name === 'sqrt') return root(s, k, st, out);
  if (READ_ARGUMENT.has(name)) {
    const [a, after] = argumentAt(s, k);
    out.text += ` ${speak(a, st.words)} `;
    return after;
  }
  pad(out, word(name, st), s, k);
  return k;
}

/** `\sqrt{x}` and `\sqrt[n]{x}`: the optional order sits in brackets, the radicand in the next argument. */
function root(s: string, from: number, st: State, out: { text: string }): number {
  let order: string | null = null;
  let k = from;
  let m = k;
  while (m < s.length && s[m] === ' ') m++;
  const close = s.indexOf(']', m);
  if (s[m] === '[' && close > 0) {
    order = speak(s.slice(m + 1, close), st.words);
    k = close + 1;
  }
  const [argument, after] = argumentAt(s, k);
  const radicand = speak(argument, st.words);
  const w = st.words;
  let lead: string;
  if (!w) lead = order && order !== '2' ? `${order}√` : '√';
  else if (order === null || order === '2') lead = w.squareRoot;
  else if (order === '3') lead = w.cubeRoot;
  else lead = w.root(order);
  out.text += ` ${lead} ${radicand} `;
  return after;
}

/** Appends `spoken` with a blank before when it would stick to a letter or digit, and after when a letter, digit or command follows. */
function pad(out: { text: string }, spoken: string, s: string, next: number): void {
  if (out.text && /[\p{L}\p{N})\]]$/u.test(out.text)) out.text += ' ';
  out.text += spoken;
  if (next < s.length && /[\p{L}\p{N}\\]/u.test(s.charAt(next))) out.text += ' ';
}

/** The spoken word of the function or symbol command `name`; an unknown one is spoken as its name. Sets the limits mode. */
function word(name: string, st: State): string {
  st.limits = name === 'sum' || name === 'prod' || name === 'int' || name === 'oint' ? 'sum' : name === 'lim' ? 'lim' : 'none';
  const w = st.words;
  const letter = UNICODE[name];
  if (!w) return SYMBOL_CHARS[name] ?? letter ?? name;
  return w.functions[name] ?? w.symbols[name] ?? letter ?? name;
}

/** `text` with every formula replaced by its spoken form in `lang` (`de`, `en`, `hu`; any other keeps the symbols). */
export function mathAsWords(text: string, lang: string): string {
  const spans = mathSpans(text);
  if (spans.length === 0) return text;
  const words = wordsOf(lang);
  let result = '';
  let position = 0;
  for (const { start, end } of spans) {
    const delimiter = text[start + 1] === '$' ? 2 : 1;
    result += text.slice(position, start) + speak(text.slice(start + delimiter, end - delimiter), words);
    position = end;
  }
  return result + text.slice(position);
}
