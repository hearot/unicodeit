// Copyright (c) 2010-2020 Sven Kreiss, Kyle Cranmer

// Port of `unicodeit/replace.py`. Keep them in sync: both are tested against
// `tests/cases.json`.

import { alphabetAliases, combiningmarks, operators, replacements, subsuperscripts } from './data.ts';

/** The result of a conversion and the index where to continue. */
type Converted = [text: string, end: number];

const COMMAND = /\\[A-Za-z]+/y;
const ACCENT = /\\['`^"~=.]/y;
const UNCONVERTED = /[\\{}]/;
const ALPHANUMERIC = /^[\p{L}\p{N}]/u;
const ENDS_ALPHANUMERIC = /[\p{L}\p{N}]$/u;
const LETTER = /^\p{L}/u;

const symbols = new Map([...replacements, ...operators]);
const maxKeyLength = Math.max(...[...symbols.keys()].map(latex => latex.length));

const chars = (...codePoints: number[]) => codePoints.map(c => String.fromCodePoint(c));

// Commands that put a mark on their argument. Some of them are listed in replacements,
// which says what they become when there is no argument.
const marks = new Map([
    ...replacements.filter(([latex, char]) => /^\\[A-Za-z]+$/.test(latex) && /^\p{Mn}$/u.test(char)),
    ...combiningmarks,
]);

// Marks that form a continuous line and therefore also go on spaces.
const lineMarks = new Set(chars(0x0305, 0x0332, 0x0333, 0x0335, 0x0336));
const [TIE, MINUS, PARTIAL, FRACTION_SLASH] = chars(0x0361, 0x2212, 0x2202, 0x2044);
const dotless = new Map([[String.fromCodePoint(0x0131), 'i'], [String.fromCodePoint(0x0237), 'j']]);

const scripts = new Map(['_', '^'].map(script => [script, new Map(
    subsuperscripts
        .filter(([latex]) => latex[0] === script)
        .map(([latex, char]) => [latex.slice(1), char]),
)]));

// Characters without a sub- or superscript form that stay readable on the baseline:
// punctuation, an arrow, ellipses, primes and spaces.
// Any other character without such a form prevents the conversion of its group.
const scriptNeutral = new Set([
    ...",;:.!?'|/",
    ...chars(0x2192, 0x2026, 0x22EF, 0x2032, 0x2033, 0x2034, 0x205F),
    ...chars(...Array.from({ length: 10 }, (_, i) => 0x2002 + i)),
]);

// Commands that only say how their argument looks, which plain text cannot show.
const textCommands = new Set([
    'mathrm', 'mathnormal', 'mathup', 'text', 'textrm', 'textup',
    'textnormal', 'textmd', 'mbox', 'hbox', 'operatorname',
].map(name => `\\${name}`));

// Commands that are separated from what is next to them.
const spacedCommands = new Set([...operators.map(([latex]) => latex), '\\operatorname', '\\pmod']);

const scriptCommands = new Map([['\\textsubscript', '_'], ['\\textsuperscript', '^']]);

const fractions = new Set(['frac', 'dfrac', 'tfrac', 'cfrac', 'sfrac', 'nicefrac'].map(name => `\\${name}`));
const vulgarFractions = new Map(
    replacements
        .filter(([latex]) => latex.startsWith('\\sfrac'))
        .map(([latex, char]) => [latex.match(/\d+/g)!.join('/'), char]),
);
const vulgarChars = new Map([...vulgarFractions].map(([fraction, char]) => [char, fraction]));

const roots = new Map([['', 0x221A], ['2', 0x221A], ['3', 0x221B], ['4', 0x221C]].map(
    ([index, char]) => [index as string, String.fromCodePoint(char as number)]));

/** What each alphabet command makes of each character. */
const alphabets = new Map<string, Map<string, string>>();
for (const [latex, char] of replacements) {
    const match = /^(\\math\w+)\{(.+)\}$/.exec(latex);
    if (!match || marks.has(match[1]) || textCommands.has(match[1])) continue;
    const base = symbols.get(match[2]) ?? match[2];
    if ([...base].length !== 1) continue;
    const alphabet = alphabets.get(match[1]) ?? new Map<string, string>();
    if (!alphabet.has(base)) alphabet.set(base, char);
    alphabets.set(match[1], alphabet);
}
for (const [alias, name] of alphabetAliases) alphabets.set(alias, alphabets.get(name)!);

const argumentCommands = new Set([
    ...marks.keys(), ...alphabets.keys(), ...textCommands, ...scriptCommands.keys(), ...fractions,
    '\\sqrt', '\\pmod', '\\ce',
]);

/** What needs no parentheses as a numerator, denominator and radicand. */
const [NUMERATOR, DENOMINATOR, RADICAND] = (() => {
    const signs = `+${MINUS}=<>\\/${FRACTION_SLASH},;:\\|${chars(0xB1, 0x2213, 0x2264, 0x2265, 0x2260).join('')}`;
    const [a, b, c, d] = chars(0x300, 0x36F, 0x20D0, 0x20FF);
    const script = `[${[...scripts.values()].flatMap(table => [...table.values()]).join('')}']`;
    const subscript = `[${[...scripts.get('_')!.values()].join('')}]`;
    const char = `[^\\s(){}\\\\${signs}\\-][${a}-${b}${c}-${d}]*`;
    const number = '[0-9]+(?:[.,][0-9]+)?';
    const root = `[${[...roots.values()].join('')}]`;
    return [
        `[${MINUS}\\-]?[^\\s${signs}\\-]+`,
        `${root}*(?:${number}|${char})${script}*(?:\\(\\))?|\\(\\)${script}*|[d${PARTIAL}]${char}${script}*`,
        `${root}*(?:${number}|${char}${subscript}*|\\(\\))`,
    ].map(pattern => new RegExp(`^(?:${pattern})$`, 'u'));
})();

// Chemical formulas
const reactionArrows = new Map([
    ['<=>>', 0x21CC], ['<<=>', 0x21CC], ['<=>', 0x21CC],
    ['<-->', 0x21C4], ['<->', 0x2194], ['->', 0x2192], ['<-', 0x2190],
].map(([latex, char]) => [latex as string, String.fromCodePoint(char as number)]));
const REACTION_ARROW = new RegExp([...reactionArrows.keys()].join('|'), 'y');
const CHARGE = /\^(?:[0-9]*[+-]|[0-9]+)/y;
const COEFFICIENT = /[0-9]+(?:[./][0-9]+)?/y;
const COUNT = /[0-9]+/y;
const ADDUCT = / ?\* ?|\.(?=[0-9A-Z])/y;
const [GAS, PRECIPITATE, ADDUCT_DOT, BOND, TRIPLE_BOND] = chars(0x2191, 0x2193, 0xB7, 0x2013, 0x2261);


/** Replace the LaTeX expressions in `f` with Unicode characters. */
export function replace(f: string): string {
    const out: string[] = [];
    let previous = '';  // the source of the last element of out
    let i = 0;
    while (i < f.length) {
        const source = matchAt(COMMAND, f, i)?.[0] ?? f[i];
        const [text, end] = convertNext(f, i);
        i = end;
        if (!text) continue;
        if (out.length > 0) {
            const [left, right] = separate(previous, out[out.length - 1], source, text);
            out[out.length - 1] = left;
            out.push(right);
        } else {
            out.push(text);
        }
        previous = source;
    }
    return out.join('');
}


/** Match a sticky regular expression at `i`. */
function matchAt(pattern: RegExp, f: string, i: number): RegExpExecArray | null {
    pattern.lastIndex = i;
    return pattern.exec(f);
}


/** The character at `i`, which can be longer than one UTF-16 code unit. */
function charAt(f: string, i: number): string {
    return i < f.length ? String.fromCodePoint(f.codePointAt(i)!) : '';
}


/** Return `left` and `right` such that they can be put next to each other. */
function separate(previous: string, left: string, source: string, right: string): [string, string] {
    const isScript = scripts.has(source);
    if (isFraction(previous, left)
        && (isScript || (!isNumber(left) && (right[0] === '(' || ALPHANUMERIC.test(right))))) {
        left = `(${left})`;
    }
    if (isFraction(source, right) && right.includes('/') && ENDS_ALPHANUMERIC.test(left)) {
        right = `(${right})`;
    }

    if ((spacedCommands.has(source) && (ENDS_ALPHANUMERIC.test(left) || /[)\]]$/.test(left)))
        || (spacedCommands.has(previous) && !isScript && ALPHANUMERIC.test(right))) {
        right = ` ${right}`;
    }
    return [left, right];
}


function isFraction(source: string, text: string): boolean {
    return (fractions.has(source) || source === '\\sqrt') && !text.startsWith('\\');
}


/** Whether `text` is a fraction that consists of fraction characters. */
function isNumber(text: string): boolean {
    return vulgarChars.has(text) || text.includes(FRACTION_SLASH);
}


/** Convert what starts at `i`. */
function convertNext(f: string, i: number): Converted {
    if (scripts.has(f[i])) return convertScript(f, i);
    if (f[i] === '-') return convertHyphens(f, i);

    const command = matchAt(COMMAND, f, i)?.[0];
    for (let length = Math.min(maxKeyLength, f.length - i); length > 0; length--) {
        const latex = f.slice(i, i + length);
        // A command ends where its letters end: \le must not match in \left.
        if (command && (length < command.length || argumentCommands.has(latex))) break;
        const char = symbols.get(latex);
        if (char !== undefined) {
            const end = i + length;
            return [char, command && !char ? skipSpaces(f, end) : end];
        }
    }

    if (command) return convertCommand(f, command, i + command.length);
    const accent = matchAt(ACCENT, f, i)?.[0];
    if (accent) return convertMark(f, accent, i + accent.length);
    if (f.startsWith('``', i)) {
        const end = f.indexOf("''", i + 2);
        if (end >= 0) return [`“${replace(f.slice(i + 2, end))}”`, end + 2];
    }
    const char = charAt(f, i);
    return [char, i + char.length];
}


/** Convert the command `latex`, whose arguments start at `i`. */
function convertCommand(f: string, latex: string, i: number): Converted {
    if (marks.has(latex)) return convertMark(f, latex, i);
    if (fractions.has(latex)) return convertFraction(f, latex, i);
    if (latex === '\\sqrt') return convertRoot(f, latex, i);
    if (latex === '\\ce') {
        const end = f[i] === '{' ? closingBrace(f, i) : null;
        return end === null ? [latex, i] : [convertFormula(f.slice(i + 1, end)), end + 1];
    }
    if (!argumentCommands.has(latex)) return [latex, i];

    const argument = convertArgument(f, latex === '\\operatorname' && f[i] === '*' ? i + 1 : i);
    if (!argument) return [latex, i];
    const [content, end] = argument;
    if (textCommands.has(latex)) return [content, end];
    if (latex === '\\pmod') return [`(mod ${content})`, end];
    const unconverted = `${latex}{${content}}`;
    const script = scriptCommands.get(latex);
    if (script) return [toScript(content, script) ?? unconverted, end];
    if (UNCONVERTED.test(content)) return [unconverted, end];
    return [toAlphabet(content, alphabets.get(latex)!), end];
}


/** Convert the argument at `i`: a group or the next letter, digit or command. */
function convertArgument(f: string, i: number): Converted | null {
    const start = skipSpaces(f, i);
    if (f[start] === '{') {
        const end = closingBrace(f, start);
        return end === null ? null : [replace(f.slice(start + 1, end)), end + 1];
    }
    if (f[start] === '\\' || ALPHANUMERIC.test(charAt(f, start))) {
        const [text, end] = convertNext(f, start);
        return UNCONVERTED.test(text) ? null : [text, end];
    }
    return null;
}


/** Convert the hyphens at `i` to a minus or a dash, unless they are part of a word. */
function convertHyphens(f: string, i: number): Converted {
    let end = i;
    while (f[end] === '-') end++;
    const count = end - i;
    if (count > 3) return [f.slice(i, end), end];  // a line
    if (count > 1) return [count === 2 ? '–' : '—', end];
    return [isInWord(f, i) ? '-' : MINUS, end];
}


/**
 * Whether the hyphen at `i` is in a compound like `e-mail`, and not in `a-b`.
 * To be a word and not a formula, some part of it needs at least three letters.
 */
function isInWord(f: string, i: number): boolean {
    let before = /[\p{L}\p{N}-]*$/u.exec(f.slice(0, i))![0];
    const command = matchAt(COMMAND, f, i - before.length - 1)?.[0];
    if (command) before = before.slice(command.length - 1);
    const after = /^[\p{L}\p{N}-]*/u.exec(f.slice(i + 1))![0];
    if (!ENDS_ALPHANUMERIC.test(before) || !ALPHANUMERIC.test(after)) return false;
    return (`${before}-${after}`.match(/\p{L}+/gu) ?? []).some(
        part => [...part].length > 2 || ['st', 'nd', 'rd', 'th'].includes(part));
}


/** Convert the sub- or superscript that starts at `i`. */
function convertScript(f: string, i: number): Converted {
    const script = f[i];
    const start = i + 1;

    if (f[start] === '{') {
        const end = closingBrace(f, start);
        if (end === null) return [script, start];
        const content = replace(f.slice(start + 1, end));
        return [toScript(content, script) ?? `${script}{${content}}`, end + 1];
    }

    if (f[start] === '\\') {
        const [content, end] = convertNext(f, start);
        return [toScript(content, script) ?? script + content, end];
    }

    const char = charAt(f, start);
    const converted = scripts.get(script)!.get(char);
    return converted === undefined ? [script, start] : [converted, start + char.length];
}


/** Return `text` as sub- or superscript or null when that is not possible. */
function toScript(text: string, script: string): string | null {
    let converted = false;
    let out = '';
    for (const char of [...text].map(c => vulgarChars.get(c) ?? c).join('')) {
        if (char === ' ') continue;  // not significant in math mode
        const scriptChar = scripts.get(script)!.get(char);
        if (scriptChar !== undefined) {
            out += scriptChar;
            converted = true;
        } else if (scriptNeutral.has(char)) {
            out += char;
        } else {
            return null;
        }
    }
    return converted ? out : null;
}


/** Return `text` with the characters of `alphabet` where it has them. */
function toAlphabet(text: string, alphabet: Map<string, string>): string {
    return [...text].map(char => {
        const [base, ...charMarks] = char.normalize('NFD');
        const styled = alphabet.get(base);
        return alphabet.get(char) ?? (styled === undefined ? char : styled + charMarks.join(''));
    }).join('');
}


/** Convert the command `latex`, whose argument starts at `i`, to a combining mark. */
function convertMark(f: string, latex: string, i: number): Converted {
    const mark = marks.get(latex)!;
    const symbol = symbols.get(latex);
    const isAccent = !/[A-Za-z]/.test(latex);
    const start = isAccent ? i : skipSpaces(f, i);

    if (f[start] === '{') {
        const end = closingBrace(f, start);
        if (end === null) return [latex, i];
        const content = replace(f.slice(start + 1, end));
        if (!content) return [symbol ?? `${latex}{}`, end + 1];
        if (UNCONVERTED.test(content)) return [`${latex}{${content}}`, end + 1];
        return [addMark(content, mark), end + 1];
    }

    if (symbol !== undefined && symbol !== mark) return [symbol, i];  // only a mark when it has braces

    // Without braces, the argument is the next letter, digit or command.
    // A negated symbol can be anything that is not part of the syntax.
    const char = charAt(f, start);
    if (char && ((isAccent ? LETTER : ALPHANUMERIC).test(char)
        || char === '\\'
        || (latex === '\\not' && !/[}_^$&]/.test(char)))) {
        const [content, end] = convertNext(f, start);
        if (content && !UNCONVERTED.test(content)) return [addMark(content, mark), end];
    }

    return [symbol ?? latex, i];
}


/** Put `mark` on every character of `text`, after the marks that are already there. */
function addMark(text: string, mark: string): string {
    return text.replace(/\P{M}\p{M}*|^\p{M}+/gu, (char, offset: number) => {
        if ((/^\s/.test(char) && !lineMarks.has(mark)) || (mark === TIE && offset > 0)) return char;
        const dotted = ((dotless.get(char) ?? char) + mark).normalize('NFC');
        return [...dotted].length === 1 ? dotted : char + mark;
    }).normalize('NFC');
}


/** Convert the fraction `latex`, whose arguments start at `i`. */
function convertFraction(f: string, latex: string, i: number): Converted {
    const numerator = convertArgument(f, i);
    const denominator = numerator && convertArgument(f, numerator[1]);
    if (!denominator) return [latex, i];
    const [over, under, end] = [tidy(numerator[0]), tidy(denominator[0]), denominator[1]];
    if (!over || !under) return [latex, i];

    const vulgar = vulgarFractions.get(`${over}/${under}`);
    if (vulgar !== undefined) return [vulgar, end];
    if (latex === '\\sfrac' || latex === '\\nicefrac') {
        const raised = toScript(over, '^');
        const lowered = toScript(under, '_');
        if (raised && lowered) return [raised + FRACTION_SLASH + lowered, end];
    }
    return [`${enclose(over, NUMERATOR)}/${enclose(under, DENOMINATOR)}`, end];
}


/** Convert the root `latex`, whose arguments start at `i`. */
function convertRoot(f: string, latex: string, i: number): Converted {
    let start = i;
    let index = '';
    if (f[i] === '[') {
        const close = f.indexOf(']', i);
        if (close < 0) return [symbols.get(latex)!, i];
        index = replace(f.slice(i + 1, close)).trim();
        start = close + 1;
    }

    let sign = roots.get(index);
    if (sign === undefined) {
        const raised = toScript(index, '^');
        if (raised === null) return [latex, i];
        sign = raised + roots.get('');
    }

    const argument = convertArgument(f, start);
    if (!argument) return [sign, start];
    const content = tidy(argument[0]);
    return [content ? sign + enclose(content, RADICAND) : sign, argument[1]];
}


/** Remove the spaces that are only there to end a command, like in `\partial x`. */
function tidy(text: string): string {
    return text.trim().replaceAll(`${PARTIAL} `, PARTIAL);
}


/** Put `text` in parentheses unless it is `simple`, whatever is in its own parentheses. */
function enclose(text: string, simple: RegExp): string {
    let outline = '';
    let shorter = text;
    while (shorter !== outline) {
        outline = shorter;
        shorter = outline.replace(/\{[^{}]+\}/g, '{}').replace(/\([^()]+\)/g, '()');
    }
    return simple.test(outline) ? text : `(${text})`;
}


/** Convert the chemical formula `f`, in the notation of mhchem. */
function convertFormula(f: string): string {
    let out = '';
    let i = 0;
    while (i < f.length) {
        const char = charAt(f, i);
        const arrow = matchAt(REACTION_ARROW, f, i)?.[0];
        const charge = matchAt(CHARGE, f, i)?.[0];
        const count = matchAt(COUNT, f, i)?.[0];
        const coefficient = matchAt(COEFFICIENT, f, i)?.[0];
        const adduct = matchAt(ADDUCT, f, i)?.[0];
        const after = f[i + 1] ?? '';
        const isFirst = out === '' || out.endsWith(' ');
        const followsAtom = /[\p{L})\]]$/u.test(out);

        if (arrow) {
            out += reactionArrows.get(arrow);
            i += arrow.length;
        } else if (charge) {
            out += toScript(charge.slice(1), '^') ?? charge;
            i += charge.length;
        } else if ((char === 'v' || char === '^') && isFirst && (after === '' || after === ' ')) {
            out += char === 'v' ? PRECIPITATE : GAS;
            i++;
        } else if (/[_^\\]/.test(char)) {
            const [text, end] = convertNext(f, i);
            out += text;
            i = end;
        } else if (count && followsAtom) {
            out += toScript(count, '_') ?? count;
            i += count.length;
        } else if (coefficient) {
            out += coefficient;
            i += coefficient.length;
        } else if (adduct && ENDS_ALPHANUMERIC.test(out)) {
            out += ADDUCT_DOT;
            i += adduct.length;
        } else if (!isFirst && (char === '+' || (char === '-' && /^[ )\],]?$/.test(after)))) {
            out += scripts.get('^')!.get(char);
            i++;
        } else if (char === '{' || char === '}') {
            i++;
        } else {
            out += char === '-' ? BOND : char === '#' ? TRIPLE_BOND : char;
            i += char.length;
        }
    }
    return out;
}


function skipSpaces(f: string, i: number): number {
    let end = i;
    while (f[end] === ' ') end++;
    return end;
}


/** Return the index of the brace that closes the one at `start`. */
function closingBrace(f: string, start: number): number | null {
    let depth = 0;
    for (let i = start; i < f.length; i++) {
        if (f[i] === '\\') i++;
        else if (f[i] === '{') depth++;
        else if (f[i] === '}' && --depth === 0) return i;
    }
    return null;
}
