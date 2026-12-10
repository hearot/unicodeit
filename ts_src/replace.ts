// Copyright (c) 2010-2020 Sven Kreiss, Kyle Cranmer

// Port of `unicodeit/replace.py`. Keep them in sync: both are tested against
// `tests/cases.json`.
//
// The input is not trusted: whatever is in it, the conversion takes linear time and a
// bounded number of stack frames.

import {
    alphabetAliases, boldMarks, combiningmarks, derivatives, operators, replacements, shortcutAlphabets,
    shortcutOperators, shortcuts, subsuperscripts, templates,
} from './data.ts';

/** The result of a conversion and the index where to continue. */
type Converted = [text: string, end: number];

/** The commands that are converted. */
interface Commands {
    /** What those without arguments become. */
    symbols: Map<string, string>;
    withArguments: Set<string>;
    /** Those that are separated from what is next to them. */
    spaced: Set<string>;
}

/**
 * What is known about the string that is being converted.
 * It keeps the conversion from doing the same work more than once.
 */
interface Context {
    depth: number;
    commands: Commands;
    /** Where the group that opens at an index closes. */
    braces: Map<number, number>;
    /**
     * The arguments that are converted already, by where they start. A command that cannot
     * be converted leaves its arguments in the text. Converting them again would take
     * exponential time when such commands are nested.
     */
    converted: Map<number, Converted>;
    /** See find. */
    missing: Set<string>;
    /** See isInWord. */
    compound: { start: number, end: number, isWord: boolean };
}

const COMMAND = /\\[A-Za-z]+/y;
const ACCENT = /\\['`^"~=.]/y;
const UNCONVERTED = /[\\{}]/;
const BRACE = /\\.|[{}]/gs;
const ALPHANUMERIC = /^[\p{L}\p{N}]/u;
const LETTER = /^\p{L}/u;
const SURROGATE_PAIR = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/;

// How deep groups and arguments can be nested. What is deeper is left as it was typed.
const MAX_DEPTH = 50;

// How long an argument can be for a command to write it twice, like \ketbra{a}, and how
// long the order of a derivative can be. Without a limit, nesting such commands would
// double the length of the result at every level.
const MAX_REPEATED = 32;

const symbols = new Map([...replacements, ...operators]);
const shortcutSymbols = new Map([...shortcuts, ...shortcutOperators]);
const maxKeyLength = Math.max(...[...symbols.keys(), ...shortcutSymbols.keys()].map(latex => latex.length));

const chars = (...codePoints: number[]) => codePoints.map(c => String.fromCodePoint(c));

// Commands that put a mark on their argument. Some of them are listed in replacements,
// which says what they become when there is no argument.
const marks = new Map([
    ...replacements.filter(([latex, char]) => /^\\[A-Za-z]+$/.test(latex) && /^\p{Mn}$/u.test(char)),
    ...combiningmarks,
]);

// Marks that form a continuous line and therefore also go on spaces.
const lineMarks = new Set(chars(0x0305, 0x0332, 0x0333, 0x0335, 0x0336));
const [TIE, MINUS, PARTIAL, DELTA, FRACTION_SLASH] = chars(0x0361, 0x2212, 0x2202, 0x03B4, 0x2044);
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

/** What a command makes of its arguments, by how many it is given. */
const templateBodies = new Map<string, Map<number, string>>();
for (const [latex, body] of templates) {
    const bodies = templateBodies.get(latex) ?? new Map<number, string>();
    bodies.set(Math.max(...[...body.matchAll(/#(\d)/g)].map(match => Number(match[1]))), body);
    templateBodies.set(latex, bodies);
}

const derivativeSigns = new Map(derivatives);
const boldMarkCommands = new Map(boldMarks);

// Commands of the physics package that can be followed by a star, which changes nothing here.
const starredCommands = new Set(['\\operatorname', '\\vb', '\\vectorbold', ...boldMarkCommands.keys()]);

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

for (const [alias, name] of shortcutAlphabets) alphabets.set(alias, alphabets.get(name)!);

const shortcutArgumentCommands = new Set([
    ...shortcutAlphabets.map(([latex]) => latex),
    ...templateBodies.keys(), ...derivativeSigns.keys(), ...boldMarkCommands.keys(),
]);

// Short names for one letter of an alphabet, like \cL for \mathcal{L}, \bR for \mathbb{R}
// and \fg for \mathfrak{g}. After \c and \b the letter is a capital: \cr and \bf are not letters.
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LETTERS = UPPERCASE + UPPERCASE.toLowerCase();
const taken = new Set([...symbols.keys(), ...argumentCommands, ...shortcutArgumentCommands, '\\fi']);
for (const [prefix, name, letters] of [
    ['\\cal', '\\mathcal', LETTERS],
    ['\\scr', '\\mathcal', LETTERS],
    ['\\bb', '\\mathbb', LETTERS],
    ['\\frak', '\\mathfrak', LETTERS],
    ['\\c', '\\mathcal', UPPERCASE],
    ['\\b', '\\mathbb', UPPERCASE],
    ['\\f', '\\mathfrak', LETTERS],
]) {
    for (const letter of letters) {
        const latex = prefix + letter;
        const char = alphabets.get(name)!.get(letter);
        if (char !== undefined && !taken.has(latex) && !shortcutSymbols.has(latex)) {
            shortcutSymbols.set(latex, char);
        }
    }
}

const standardCommands: Commands = { symbols, withArguments: argumentCommands, spaced: spacedCommands };
const commandsAndShortcuts: Commands = {
    symbols: new Map([...symbols, ...shortcutSymbols]),
    withArguments: new Set([...argumentCommands, ...shortcutArgumentCommands]),
    spaced: new Set([...spacedCommands, ...shortcutOperators.map(([latex]) => latex)]),
};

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
        `${root}*(?:${number}|${char})${script}*(?:\\(\\))?|\\(\\)${script}*|[d${PARTIAL}${DELTA}]${char}${script}*`,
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


export interface ReplaceOptions {
    /**
     * Whether to convert the shortcuts too: commands that many preambles and packages define,
     * like `\RR` and `\abs{x}`. Without them, they are left as they were typed. True by default.
     */
    shortcuts?: boolean;
}


/** Replace the LaTeX expressions in `f` with Unicode characters. */
export function replace(f: string, { shortcuts = true }: ReplaceOptions = {}): string {
    return convert(f, 0, shortcuts ? commandsAndShortcuts : standardCommands);
}


function newContext(f: string, depth: number, commands: Commands): Context {
    return {
        depth,
        commands,
        braces: matchBraces(f),
        converted: new Map(),
        missing: new Set(),
        compound: { start: 0, end: 0, isWord: false },
    };
}


/** Convert `f`, which is nested `depth` levels deep in the input. */
function convert(f: string, depth: number, commands: Commands): string {
    if (depth > MAX_DEPTH) return f;
    const context = newContext(f, depth, commands);
    const out: string[] = [];
    let previous = '';  // the source of the last element of out
    let i = 0;
    while (i < f.length) {
        const source = matchAt(COMMAND, f, i)?.[0] ?? f[i];
        const [text, end] = context.converted.get(i) ?? convertNext(f, i, context);
        i = end;
        if (!text) continue;
        if (out.length > 0) {
            const [left, right] = separate(previous, out[out.length - 1], source, text, commands);
            out[out.length - 1] = left;
            out.push(right);
        } else {
            out.push(text);
        }
        previous = source;
    }
    return out.join('');
}


/** Convert the part of `f` from `start` to `end`, which is nested one level deeper. */
function convertPart(f: string, start: number, end: number, context: Context): string {
    return convert(f.slice(start, end), context.depth + 1, context.commands);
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


/** The character that ends at `end`, which can be longer than one UTF-16 code unit. */
function charBefore(f: string, end: number): string {
    const pair = f.slice(Math.max(end - 2, 0), end);
    return SURROGATE_PAIR.test(pair) ? pair : pair.slice(-1);
}


function endsAlphanumeric(text: string): boolean {
    return ALPHANUMERIC.test(charBefore(text, text.length));
}


/** Return `left` and `right` such that they can be put next to each other. */
function separate(
    previous: string, left: string, source: string, right: string, commands: Commands,
): [string, string] {
    const isScript = scripts.has(source);
    if (isFraction(previous, left)
        && (isScript || (!isNumber(left) && (right[0] === '(' || ALPHANUMERIC.test(right))))) {
        left = `(${left})`;
    }
    if (isFraction(source, right) && right.includes('/') && endsAlphanumeric(left)) {
        right = `(${right})`;
    }
    // \bra{a}\ket{b} is written with one bar.
    if (previous === '\\bra' && source === '\\ket' && left.endsWith('|') && right.startsWith('|')) {
        right = right.slice(1);
    }

    if ((commands.spaced.has(source) && (endsAlphanumeric(left) || left.endsWith(')') || left.endsWith(']')))
        || (commands.spaced.has(previous) && !isScript && ALPHANUMERIC.test(right))) {
        right = ` ${right}`;
    }
    return [left, right];
}


function isFraction(source: string, text: string): boolean {
    return (fractions.has(source) || derivativeSigns.has(source) || source === '\\sqrt') && !text.startsWith('\\');
}


/** Whether `text` is a fraction that consists of fraction characters. */
function isNumber(text: string): boolean {
    return vulgarChars.has(text) || text.includes(FRACTION_SLASH);
}


/** Convert what starts at `i`. */
function convertNext(f: string, i: number, context: Context): Converted {
    if (scripts.has(f[i])) return convertScript(f, i, context);
    if (f[i] === '-') return convertHyphens(f, i, context);

    const { symbols, withArguments } = context.commands;
    const command = matchAt(COMMAND, f, i)?.[0];
    for (let length = Math.min(maxKeyLength, f.length - i); length > 0; length--) {
        const latex = f.slice(i, i + length);
        // A command ends where its letters end: \le must not match in \left.
        if (command && (length < command.length || withArguments.has(latex))) break;
        const char = symbols.get(latex);
        if (char !== undefined) {
            const end = i + length;
            return [char, command && !char ? skipSpaces(f, end) : end];
        }
    }

    if (command) return convertCommand(f, command, i + command.length, context);
    const accent = matchAt(ACCENT, f, i)?.[0];
    if (accent) return convertMark(f, accent, i + accent.length, context);
    if (f.startsWith('``', i)) {
        const end = find(f, "''", i + 2, context);
        if (end >= 0) return [`“${convertPart(f, i + 2, end, context)}”`, end + 2];
    }
    const char = charAt(f, i);
    return [char, i + char.length];
}


/** Convert what starts at `i` as the argument of a command, unless that is done already. */
function convertInner(f: string, i: number, context: Context): Converted {
    let converted = context.converted.get(i);
    if (!converted) {
        const char = charAt(f, i);
        if (context.depth >= MAX_DEPTH) return [char, i + char.length];
        context.depth++;
        converted = convertNext(f, i, context);
        context.depth--;
        context.converted.set(i, converted);
    }
    return converted;
}


/** Return where `text` is in `f` from `i` on, without searching again for what is not there. */
function find(f: string, text: string, i: number, context: Context): number {
    if (context.missing.has(text)) return -1;
    const index = f.indexOf(text, i);
    if (index < 0) context.missing.add(text);
    return index;
}


/** Convert the command `latex`, whose arguments start at `i`. */
function convertCommand(f: string, latex: string, i: number, context: Context): Converted {
    if (!context.commands.withArguments.has(latex)) return [latex, i];
    if (marks.has(latex)) return convertMark(f, latex, i, context);
    if (fractions.has(latex)) return convertFraction(f, latex, i, context);
    if (latex === '\\sqrt') return convertRoot(f, latex, i, context);
    if (latex === '\\ce') {
        const end = context.braces.get(i);
        if (end === undefined || context.depth >= MAX_DEPTH) return [latex, i];
        return [convertFormula(f.slice(i + 1, end), context.depth + 1, context.commands), end + 1];
    }
    if (templateBodies.has(latex)) return convertTemplate(f, latex, i, context);
    if (derivativeSigns.has(latex)) return convertDerivative(f, latex, i, context);

    const start = starredCommands.has(latex) && f[i] === '*' ? i + 1 : i;
    const argument = convertArgument(f, start, context);
    if (!argument) return [latex, i];
    const [content, end] = argument;
    if (textCommands.has(latex)) return [content, end];
    if (latex === '\\pmod') return [`(mod ${content})`, end];
    const unconverted = `${latex}{${content}}`;
    const script = scriptCommands.get(latex);
    if (script) return [toScript(content, script) ?? unconverted, end];
    if (UNCONVERTED.test(content)) return [unconverted, end];
    const mark = boldMarkCommands.get(latex);
    if (mark) return [addMark(toAlphabet(content, alphabets.get('\\mathbf')!), marks.get(mark)!), end];
    return [toAlphabet(content, alphabets.get(latex)!), end];
}


/** Convert the command `latex`, whose arguments start at `i`, to the text it stands for. */
function convertTemplate(f: string, latex: string, i: number, context: Context): Converted {
    const bodies = templateBodies.get(latex)!;
    const [least, most] = [Math.min(...bodies.keys()), Math.max(...bodies.keys())];
    let end = f[i] === '*' ? i + 1 : i;
    const contents: string[] = [];
    while (contents.length < most) {
        // The arguments that the command can do without are in braces, right after the others.
        if (contents.length >= least && f[end] !== '{') break;
        const argument = convertArgument(f, end, context);
        if (!argument) break;
        contents.push(argument[0]);
        end = argument[1];
    }

    const body = bodies.get(contents.length);
    if (body === undefined) return [latex, i];
    for (const [index, content] of contents.entries()) {
        if (body.split(`#${index + 1}`).length > 2 && [...content].length > MAX_REPEATED) return [latex, i];
    }
    return [body.replace(/#(\d)/g, (_, number: string) => contents[Number(number) - 1]), end];
}


/**
 * Convert the derivative `latex`, whose arguments start at `i`, to a fraction.
 *
 * The arguments are an order in brackets, what is derived and one or two variables.
 * Only the first variable is needed.
 */
function convertDerivative(f: string, latex: string, i: number, context: Context): Converted {
    const sign = derivativeSigns.get(latex)!;
    let start = f[i] === '*' ? i + 1 : i;
    let order = '';
    if (f[start] === '[') {
        // twice as far as in Python: a character can be two UTF-16 code units long
        const close = f.slice(start, start + 2 * MAX_REPEATED + 2).indexOf(']');
        const inner = f.slice(start + 1, start + close);
        if (close < 0 || [...inner].length > MAX_REPEATED) return [latex, i];
        order = toScript(convertPart(f, start + 1, start + close, context).trim(), '^') ?? '';
        if (!order) return [latex, i];
        start += close + 1;
    }

    const contents: string[] = [];
    let end = start;
    while (contents.length < 3) {
        if (contents.length > 0 && f[end] !== '{') break;
        const argument = convertArgument(f, end, context);
        if (!argument) break;
        contents.push(tidy(argument[0]));
        end = argument[1];
    }
    if (contents.length === 0 || contents.includes('')) return [latex, i];

    const variables = contents.length > 1 ? contents.slice(1) : contents;
    if (variables.length > 1) order ||= scripts.get('^')!.get(String(variables.length))!;
    const over = sign + order + (contents.length > 1 ? enclose(contents[0], DENOMINATOR) : '');
    let under = variables.map(variable => sign + enclose(variable, RADICAND)).join('');
    if (variables.length === 1) under += order;
    return [`${over}/${enclose(under, DENOMINATOR)}`, end];
}


/** Convert the argument at `i`: a group or the next letter, digit or command. */
function convertArgument(f: string, i: number, context: Context): Converted | null {
    const start = skipSpaces(f, i);
    if (f[start] === '{') {
        const end = context.braces.get(start);
        if (end === undefined) return null;
        let group = context.converted.get(start);
        if (!group) {
            group = [`{${convertPart(f, start + 1, end, context)}}`, end + 1];
            context.converted.set(start, group);
        }
        return [group[0].slice(1, -1), end + 1];
    }
    if (f[start] === '\\' || ALPHANUMERIC.test(charAt(f, start))) {
        const [text, end] = convertInner(f, start, context);
        return UNCONVERTED.test(text) ? null : [text, end];
    }
    return null;
}


/** Convert the hyphens at `i` to a minus or a dash, unless they are part of a word. */
function convertHyphens(f: string, i: number, context: Context): Converted {
    let end = i;
    while (f[end] === '-') end++;
    const count = end - i;
    if (count > 3) return [f.slice(i, end), end];  // a line
    if (count > 1) return [count === 2 ? '–' : '—', end];
    return [isInWord(f, i, context) ? '-' : MINUS, end];
}


/**
 * Whether the hyphen at `i` is in a compound like `e-mail`, and not in `a-b`.
 * To be a word and not a formula, some part of it needs at least three letters.
 * The compound is kept for its other hyphens.
 */
function isInWord(f: string, i: number, context: Context): boolean {
    if (i < context.compound.start || i >= context.compound.end) {
        const isPart = (char: string) => char === '-' || ALPHANUMERIC.test(char);
        let start = i;
        for (let char = charBefore(f, start); char && isPart(char); char = charBefore(f, start)) {
            start -= char.length;
        }
        const command = start > 0 ? matchAt(COMMAND, f, start - 1)?.[0] : undefined;
        if (command) start += command.length - 1;
        let end = i + 1;
        for (let char = charAt(f, end); char && isPart(char); char = charAt(f, end)) {
            end += char.length;
        }
        const isWord = (f.slice(start, end).match(/\p{L}+/gu) ?? []).some(
            part => [...part].length > 2 || ['st', 'nd', 'rd', 'th'].includes(part));
        context.compound = { start, end, isWord };
    }
    const { start, end, isWord } = context.compound;
    return isWord && start < i && i < end - 1 && f[i - 1] !== '-' && f[i + 1] !== '-';
}


/** Convert the sub- or superscript that starts at `i`. */
function convertScript(f: string, i: number, context: Context): Converted {
    const script = f[i];
    const start = i + 1;

    if (f[start] === '{') {
        const end = context.braces.get(start);
        if (end === undefined) return [script, start];
        const content = convertPart(f, start + 1, end, context);
        return [toScript(content, script) ?? `${script}{${content}}`, end + 1];
    }

    if (f[start] === '\\') {
        const [content, end] = convertInner(f, start, context);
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
function convertMark(f: string, latex: string, i: number, context: Context): Converted {
    const mark = marks.get(latex)!;
    const symbol = context.commands.symbols.get(latex);
    const isAccent = !/[A-Za-z]/.test(latex);
    const start = isAccent ? i : skipSpaces(f, i);

    if (f[start] === '{') {
        const end = context.braces.get(start);
        if (end === undefined) return [latex, i];
        const content = convertPart(f, start + 1, end, context);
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
        const [content, end] = convertInner(f, start, context);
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
function convertFraction(f: string, latex: string, i: number, context: Context): Converted {
    const numerator = convertArgument(f, i, context);
    const denominator = numerator && convertArgument(f, numerator[1], context);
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
function convertRoot(f: string, latex: string, i: number, context: Context): Converted {
    let start = i;
    let index = '';
    if (f[i] === '[') {
        const close = find(f, ']', i, context);
        if (close < 0) return [symbols.get(latex)!, i];
        index = convertPart(f, i + 1, close, context);
        start = close + 1;
    }

    let sign = roots.get(index.trim());
    if (sign === undefined) {
        const raised = toScript(index.trim(), '^');
        if (raised === null) return [`${latex}[${index}]`, start];  // the index is not converted again
        sign = raised + roots.get('');
    }

    const argument = convertArgument(f, start, context);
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
function convertFormula(f: string, depth: number, commands: Commands): string {
    const context = newContext(f, depth, commands);
    const out: string[] = [];
    let before = '';  // the last character of out
    let i = 0;
    while (i < f.length) {
        const char = charAt(f, i);
        const arrow = matchAt(REACTION_ARROW, f, i)?.[0];
        const charge = matchAt(CHARGE, f, i)?.[0];
        const count = matchAt(COUNT, f, i)?.[0];
        const coefficient = matchAt(COEFFICIENT, f, i)?.[0];
        const adduct = matchAt(ADDUCT, f, i)?.[0];
        const after = f[i + 1] ?? '';
        const isFirst = before === '' || before === ' ';
        const followsAtom = /^[\p{L})\]]/u.test(before);

        let text: string;
        let end: number;
        if (arrow) {
            [text, end] = [reactionArrows.get(arrow)!, i + arrow.length];
        } else if (charge) {
            [text, end] = [toScript(charge.slice(1), '^') ?? charge, i + charge.length];
        } else if ((char === 'v' || char === '^') && isFirst && (after === '' || after === ' ')) {
            [text, end] = [char === 'v' ? PRECIPITATE : GAS, i + 1];
        } else if (/[_^\\]/.test(char)) {
            [text, end] = context.converted.get(i) ?? convertNext(f, i, context);
        } else if (count && followsAtom) {
            [text, end] = [toScript(count, '_') ?? count, i + count.length];
        } else if (coefficient) {
            [text, end] = [coefficient, i + coefficient.length];
        } else if (adduct && ALPHANUMERIC.test(before)) {
            [text, end] = [ADDUCT_DOT, i + adduct.length];
        } else if (!isFirst && (char === '+' || (char === '-' && /^[ )\],]?$/.test(after)))) {
            [text, end] = [scripts.get('^')!.get(char)!, i + 1];
        } else if (char === '{' || char === '}') {
            [text, end] = context.converted.get(i) ?? ['', i + 1];
        } else {
            [text, end] = [char === '-' ? BOND : char === '#' ? TRIPLE_BOND : char, i + char.length];
        }

        i = end;
        if (text) {
            out.push(text);
            before = charBefore(text, text.length);
        }
    }
    return out.join('');
}


function skipSpaces(f: string, i: number): number {
    let end = i;
    while (f[end] === ' ') end++;
    return end;
}


/** Return the index of the closing brace for every opening brace of `f` that has one. */
function matchBraces(f: string): Map<number, number> {
    const closing = new Map<number, number>();
    const opened: number[] = [];
    for (const brace of f.matchAll(BRACE)) {
        if (brace[0] === '{') opened.push(brace.index);
        else if (brace[0] === '}' && opened.length > 0) closing.set(opened.pop()!, brace.index);
    }
    return closing;
}
