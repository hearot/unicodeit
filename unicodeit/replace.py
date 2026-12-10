# Copyright (c) 2010 Sven Kreiss, Kyle Cranmer
"""Convert LaTeX to Unicode with a single left-to-right scan.

`ts_src/replace.ts` is a port of this module. Keep them in sync: both are tested
against `tests/cases.json`.

Anything that has no faithful Unicode equivalent is left as it was typed.
"""

import re
import unicodedata

from .data import ALPHABET_ALIASES, COMBININGMARKS, OPERATORS, REPLACEMENTS, SUBSUPERSCRIPTS

COMMAND = re.compile(r'\\[A-Za-z]+')
ACCENT = re.compile(r'\\[\'`^"~=.]')
UNCONVERTED = re.compile(r'[\\{}]')

SYMBOLS = dict(REPLACEMENTS + OPERATORS)
MAX_KEY_LENGTH = max(len(latex) for latex in SYMBOLS)

# Commands that put a mark on their argument. Some of them are listed in REPLACEMENTS,
# which says what they become when there is no argument.
MARKS = {
    latex: char
    for latex, char in REPLACEMENTS
    if COMMAND.fullmatch(latex) and len(char) == 1 and unicodedata.category(char) == 'Mn'
}
MARKS.update(COMBININGMARKS)

# Marks that form a continuous line and therefore also go on spaces.
LINE_MARKS = {chr(c) for c in (0x0305, 0x0332, 0x0333, 0x0335, 0x0336)}
TIE = chr(0x0361)
DOTLESS = {chr(0x0131): 'i', chr(0x0237): 'j'}

SCRIPTS = {
    script: {latex[1:]: char for latex, char in SUBSUPERSCRIPTS if latex[0] == script} for script in '_^'
}

# Characters without a sub- or superscript form that stay readable on the baseline.
# Any other character without such a form prevents the conversion of its group.
SCRIPT_NEUTRAL = {
    *",;:.!?'|/",
    chr(0x2192),  # arrow
    *map(chr, (0x2026, 0x22EF)),  # ellipses
    *map(chr, (0x2032, 0x2033, 0x2034)),  # primes
    *map(chr, (*range(0x2002, 0x200C), 0x205F)),  # spaces
}

# Commands that only say how their argument looks, which plain text cannot show.
TEXT_COMMANDS = {
    *(r'\mathrm', r'\mathnormal', r'\mathup', r'\text', r'\textrm', r'\textup'),
    *(r'\textnormal', r'\textmd', r'\mbox', r'\hbox', r'\operatorname'),
}

# Commands that are separated from what is next to them.
SPACED_COMMANDS = {latex for latex, _ in OPERATORS} | {r'\operatorname', r'\pmod'}

SCRIPT_COMMANDS = {r'\textsubscript': '_', r'\textsuperscript': '^'}

FRACTIONS = {r'\frac', r'\dfrac', r'\tfrac', r'\cfrac', r'\sfrac', r'\nicefrac'}
FRACTION_SLASH = chr(0x2044)
VULGAR_FRACTIONS = {
    tuple(re.findall(r'\d+', latex)): char for latex, char in REPLACEMENTS if latex.startswith(r'\sfrac')
}
VULGAR_CHARS = {char: '/'.join(parts) for parts, char in VULGAR_FRACTIONS.items()}

MINUS = chr(0x2212)
PARTIAL = chr(0x2202)
ROOTS = {'': chr(0x221A), '2': chr(0x221A), '3': chr(0x221B), '4': chr(0x221C)}


def _alphabets() -> dict[str, dict[str, str]]:
    """Return what each alphabet command makes of each character."""
    alphabets: dict[str, dict[str, str]] = {}
    for latex, char in REPLACEMENTS:
        match = re.fullmatch(r'(\\math\w+)\{(.+)\}', latex)
        if match and match[1] not in MARKS and match[1] not in TEXT_COMMANDS:
            base = SYMBOLS.get(match[2], match[2])
            if len(base) == 1:
                alphabets.setdefault(match[1], {}).setdefault(base, char)
    for alias, name in ALPHABET_ALIASES:
        alphabets[alias] = alphabets[name]
    return alphabets


ALPHABETS = _alphabets()

ARGUMENT_COMMANDS = {
    *MARKS,
    *ALPHABETS,
    *TEXT_COMMANDS,
    *SCRIPT_COMMANDS,
    *FRACTIONS,
    *(r'\sqrt', r'\pmod', r'\ce'),
}


def _simple_patterns() -> tuple[re.Pattern[str], re.Pattern[str], re.Pattern[str]]:
    """Return what needs no parentheses as a numerator, denominator and radicand."""
    signs = f'+{MINUS}=<>/{FRACTION_SLASH},;:|' + ''.join(map(chr, (0xB1, 0x2213, 0x2264, 0x2265, 0x2260)))
    mark = f'[{chr(0x300)}-{chr(0x36F)}{chr(0x20D0)}-{chr(0x20FF)}]'
    script = ''.join(char for chars in SCRIPTS.values() for char in chars.values())
    script = f"[{script}']"
    subscript = f'[{"".join(SCRIPTS["_"].values())}]'
    char = rf'[^\s(){{}}\\{signs}-]{mark}*'
    number = r'[0-9]+(?:[.,][0-9]+)?'
    root = f'[{"".join(ROOTS.values())}]'
    return (
        re.compile(rf'[{MINUS}-]?[^\s{signs}-]+'),
        re.compile(
            rf'{root}*(?:{number}|{char}){script}*(?:\(\))?|\(\){script}*|[d{PARTIAL}]{char}{script}*'
        ),
        re.compile(rf'{root}*(?:{number}|{char}{subscript}*|\(\))'),
    )


NUMERATOR, DENOMINATOR, RADICAND = _simple_patterns()

# Chemical formulas
REACTION_ARROWS = {
    **{latex: chr(0x21CC) for latex in ('<=>>', '<<=>', '<=>')},
    **{'<-->': chr(0x21C4), '<->': chr(0x2194), '->': chr(0x2192), '<-': chr(0x2190)},
}
REACTION_ARROW = re.compile('|'.join(REACTION_ARROWS))
CHARGE = re.compile(r'\^(?:[0-9]*[+-]|[0-9]+)')
COEFFICIENT = re.compile(r'[0-9]+(?:[./][0-9]+)?')
COUNT = re.compile(r'[0-9]+')
ADDUCT = re.compile(r' ?\* ?|\.(?=[0-9A-Z])')


def replace(f: str) -> str:
    """Replace the LaTeX expressions in `f` with Unicode characters."""
    out: list[str] = []
    previous = ''  # the source of the last element of out
    i = 0
    while i < len(f):
        command = COMMAND.match(f, i)
        source = command.group() if command else f[i]
        text, i = _convert_next(f, i)
        if not text:
            continue
        if out:
            out[-1], text = _separate(previous, out[-1], source, text)
        out.append(text)
        previous = source
    return ''.join(out)


def _separate(previous: str, left: str, source: str, right: str) -> tuple[str, str]:
    """Return `left` and `right` such that they can be put next to each other."""
    is_script = source in SCRIPTS
    if _is_fraction(previous, left) and (
        is_script or (not _is_number(left) and (right[0] == '(' or right[0].isalnum()))
    ):
        left = f'({left})'
    if _is_fraction(source, right) and '/' in right and left[-1].isalnum():
        right = f'({right})'

    if (source in SPACED_COMMANDS and (left[-1].isalnum() or left[-1] in ')]')) or (
        previous in SPACED_COMMANDS and not is_script and right[0].isalnum()
    ):
        right = ' ' + right
    return left, right


def _is_fraction(source: str, text: str) -> bool:
    return (source in FRACTIONS or source == r'\sqrt') and not text.startswith('\\')


def _is_number(text: str) -> bool:
    """Whether `text` is a fraction that consists of fraction characters."""
    return text in VULGAR_CHARS or FRACTION_SLASH in text


def _convert_next(f: str, i: int) -> tuple[str, int]:
    """Convert what starts at `i`. Return the result and where to continue."""
    if f[i] in SCRIPTS:
        return _convert_script(f, i)
    if f[i] == '-':
        return _convert_hyphens(f, i)

    command = COMMAND.match(f, i)
    for length in range(min(MAX_KEY_LENGTH, len(f) - i), 0, -1):
        latex = f[i : i + length]
        # A command ends where its letters end: \le must not match in \left.
        if command and (i + length < command.end() or latex in ARGUMENT_COMMANDS):
            break
        if latex in SYMBOLS:
            end = i + length
            if command and not SYMBOLS[latex]:
                end = _skip_spaces(f, end)
            return SYMBOLS[latex], end

    if command:
        return _convert_command(f, command.group(), command.end())
    accent = ACCENT.match(f, i)
    if accent:
        return _convert_mark(f, accent.group(), accent.end())
    if f.startswith('``', i):
        end = f.find("''", i + 2)
        if end >= 0:
            return chr(0x201C) + replace(f[i + 2 : end]) + chr(0x201D), end + 2
    return f[i], i + 1


def _convert_command(f: str, latex: str, i: int) -> tuple[str, int]:
    """Convert the command `latex`, whose arguments start at `i`."""
    if latex in MARKS:
        return _convert_mark(f, latex, i)
    if latex in FRACTIONS:
        return _convert_fraction(f, latex, i)
    if latex == r'\sqrt':
        return _convert_root(f, latex, i)
    if latex == r'\ce':
        end = _closing_brace(f, i) if f.startswith('{', i) else None
        return (latex, i) if end is None else (_convert_formula(f[i + 1 : end]), end + 1)
    if latex not in ARGUMENT_COMMANDS:
        return latex, i

    start = i + 1 if latex == r'\operatorname' and f.startswith('*', i) else i
    argument = _argument(f, start)
    if not argument:
        return latex, i
    content, end = argument
    if latex in TEXT_COMMANDS:
        return content, end
    if latex == r'\pmod':
        return f'(mod {content})', end
    if latex in SCRIPT_COMMANDS:
        return _to_script(content, SCRIPT_COMMANDS[latex]) or f'{latex}{{{content}}}', end
    if UNCONVERTED.search(content):
        return f'{latex}{{{content}}}', end
    return _to_alphabet(content, ALPHABETS[latex]), end


def _argument(f: str, i: int) -> tuple[str, int] | None:
    """Convert the argument at `i`: a group or the next letter, digit or command."""
    i = _skip_spaces(f, i)
    if i == len(f):
        return None
    if f[i] == '{':
        end = _closing_brace(f, i)
        return None if end is None else (replace(f[i + 1 : end]), end + 1)
    if f[i].isalnum() or f[i] == '\\':
        text, end = _convert_next(f, i)
        return None if UNCONVERTED.search(text) else (text, end)
    return None


def _convert_hyphens(f: str, i: int) -> tuple[str, int]:
    """Convert the hyphens at `i` to a minus or a dash, unless they are part of a word."""
    end = i
    while end < len(f) and f[end] == '-':
        end += 1
    count = end - i
    if count > 3:  # a line
        return f[i:end], end
    if count > 1:
        return chr(0x2013 if count == 2 else 0x2014), end
    return '-' if _is_in_word(f, i) else MINUS, end


def _is_in_word(f: str, i: int) -> bool:
    """Whether the hyphen at `i` is in a compound like `e-mail`, and not in `a-b`.

    To be a word and not a formula, some part of it needs at least three letters.
    """
    start = i
    while start > 0 and (f[start - 1].isalnum() or f[start - 1] == '-'):
        start -= 1
    command = COMMAND.match(f, start - 1) if start > 0 else None
    if command:
        start = command.end()
    end = i + 1
    while end < len(f) and (f[end].isalnum() or f[end] == '-'):
        end += 1
    if not start < i < end - 1 or '-' in (f[i - 1], f[i + 1]):
        return False
    parts = ''.join(char if char.isalpha() else ' ' for char in f[start:end]).split()
    return any(len(part) > 2 or part in ('st', 'nd', 'rd', 'th') for part in parts)


def _convert_script(f: str, i: int) -> tuple[str, int]:
    """Convert the sub- or superscript that starts at `i`."""
    script = f[i]
    start = i + 1
    if start == len(f):
        return script, start

    if f[start] == '{':
        end = _closing_brace(f, start)
        if end is None:
            return script, start
        content = replace(f[start + 1 : end])
        converted = _to_script(content, script)
        return converted or f'{script}{{{content}}}', end + 1

    if f[start] == '\\':
        content, end = _convert_next(f, start)
        converted = _to_script(content, script)
        return converted or script + content, end

    if f[start] in SCRIPTS[script]:
        return SCRIPTS[script][f[start]], start + 1
    return script, start


def _to_script(text: str, script: str) -> str | None:
    """Return `text` as sub- or superscript or None when that is not possible."""
    converted = False
    out = []
    for char in ''.join(VULGAR_CHARS.get(char, char) for char in text):
        if char == ' ':  # not significant in math mode
            continue
        if char in SCRIPTS[script]:
            out.append(SCRIPTS[script][char])
            converted = True
        elif char in SCRIPT_NEUTRAL:
            out.append(char)
        else:
            return None
    return ''.join(out) if converted else None


def _to_alphabet(text: str, alphabet: dict[str, str]) -> str:
    """Return `text` with the characters of `alphabet` where it has them."""
    out = []
    for char in text:
        base, *marks = list(unicodedata.normalize('NFD', char))
        if char in alphabet:
            out.append(alphabet[char])
        elif base in alphabet:
            out.append(alphabet[base] + ''.join(marks))
        else:
            out.append(char)
    return ''.join(out)


def _convert_mark(f: str, latex: str, i: int) -> tuple[str, int]:
    """Convert the command `latex`, whose argument starts at `i`, to a combining mark."""
    is_accent = ACCENT.fullmatch(latex) is not None
    start = i if is_accent else _skip_spaces(f, i)

    if f.startswith('{', start):
        end = _closing_brace(f, start)
        if end is None:
            return latex, i
        content = replace(f[start + 1 : end])
        if not content:
            return SYMBOLS.get(latex, latex + '{}'), end + 1
        if UNCONVERTED.search(content):
            return f'{latex}{{{content}}}', end + 1
        return _add_mark(content, MARKS[latex]), end + 1

    if SYMBOLS.get(latex, MARKS[latex]) != MARKS[latex]:  # only a mark when it has braces
        return SYMBOLS[latex], i

    # Without braces, the argument is the next letter, digit or command.
    # A negated symbol can be anything that is not part of the syntax.
    if start < len(f) and (
        (f[start].isalpha() if is_accent else f[start].isalnum())
        or f[start] == '\\'
        or (latex == r'\not' and f[start] not in '}_^$&')
    ):
        content, end = _convert_next(f, start)
        if content and not UNCONVERTED.search(content):
            return _add_mark(content, MARKS[latex]), end

    return SYMBOLS.get(latex, latex), i


def _add_mark(text: str, mark: str) -> str:
    """Put `mark` on every character of `text`, after the marks that are already there."""
    out: list[str] = []
    for char in text:
        if out and unicodedata.category(char).startswith('M'):
            out[-1] += char
        else:
            out.append(char)
    for i, char in enumerate(out):
        if (char[0].isspace() and mark not in LINE_MARKS) or (mark == TIE and i > 0):
            continue
        dotted = unicodedata.normalize('NFC', DOTLESS.get(char, char) + mark)
        out[i] = dotted if len(dotted) == 1 else char + mark
    return unicodedata.normalize('NFC', ''.join(out))


def _convert_fraction(f: str, latex: str, i: int) -> tuple[str, int]:
    """Convert the fraction `latex`, whose arguments start at `i`."""
    numerator = _argument(f, i)
    denominator = _argument(f, numerator[1]) if numerator else None
    if not numerator or not denominator:
        return latex, i
    over, under, end = _tidy(numerator[0]), _tidy(denominator[0]), denominator[1]
    if not over or not under:
        return latex, i

    if (over, under) in VULGAR_FRACTIONS:
        return VULGAR_FRACTIONS[over, under], end
    if latex in (r'\sfrac', r'\nicefrac'):
        raised, lowered = _to_script(over, '^'), _to_script(under, '_')
        if raised and lowered:
            return raised + FRACTION_SLASH + lowered, end
    return _enclose(over, NUMERATOR) + '/' + _enclose(under, DENOMINATOR), end


def _convert_root(f: str, latex: str, i: int) -> tuple[str, int]:
    """Convert the root `latex`, whose arguments start at `i`."""
    start = i
    index = ''
    if f.startswith('[', i):
        close = f.find(']', i)
        if close < 0:
            return SYMBOLS[latex], i
        index = replace(f[i + 1 : close]).strip()
        start = close + 1

    sign = ROOTS.get(index)
    if sign is None:
        raised = _to_script(index, '^')
        if raised is None:
            return latex, i
        sign = raised + ROOTS['']

    argument = _argument(f, start)
    if not argument:
        return sign, start
    content = _tidy(argument[0])
    return sign + _enclose(content, RADICAND) if content else sign, argument[1]


def _tidy(text: str) -> str:
    """Remove the spaces that are only there to end a command, like in `\\partial x`."""
    return text.strip().replace(PARTIAL + ' ', PARTIAL)


def _enclose(text: str, simple: re.Pattern[str]) -> str:
    """Put `text` in parentheses unless it is `simple`, whatever is in its own parentheses."""
    outline = ''
    shorter = text
    while shorter != outline:
        outline = shorter
        shorter = re.sub(r'\([^()]+\)', '()', re.sub(r'\{[^{}]+\}', '{}', outline))
    return text if simple.fullmatch(outline) else f'({text})'


def _convert_formula(f: str) -> str:
    """Convert the chemical formula `f`, in the notation of mhchem."""
    out = ''
    i = 0
    while i < len(f):
        before = out[-1:]
        after = f[i + 1 : i + 2]
        is_first = before in ('', ' ')
        follows_atom = before.isalpha() or before in (')', ']')

        if arrow := REACTION_ARROW.match(f, i):
            out += REACTION_ARROWS[arrow.group()]
            i = arrow.end()
        elif charge := CHARGE.match(f, i):
            out += _to_script(charge.group()[1:], '^') or charge.group()
            i = charge.end()
        elif f[i] in 'v^' and is_first and after in ('', ' '):
            out += chr(0x2193 if f[i] == 'v' else 0x2191)
            i += 1
        elif f[i] in '_^\\':
            text, i = _convert_next(f, i)
            out += text
        elif follows_atom and (number := COUNT.match(f, i)):
            out += _to_script(number.group(), '_') or number.group()
            i = number.end()
        elif number := COEFFICIENT.match(f, i):
            out += number.group()
            i = number.end()
        elif before.isalnum() and (adduct := ADDUCT.match(f, i)):
            out += chr(0xB7)
            i = adduct.end()
        elif f[i] in '+-' and not is_first and (f[i] == '+' or after in ('', *' )],')):
            out += SCRIPTS['^'][f[i]]
            i += 1
        elif f[i] in '{}':
            i += 1
        else:
            out += {'-': chr(0x2013), '#': chr(0x2261)}.get(f[i], f[i])
            i += 1
    return out


def _skip_spaces(f: str, i: int) -> int:
    while i < len(f) and f[i] == ' ':
        i += 1
    return i


def _closing_brace(f: str, start: int) -> int | None:
    """Return the index of the brace that closes the one at `start`."""
    depth = 0
    i = start
    while i < len(f):
        if f[i] == '\\':
            i += 1
        elif f[i] == '{':
            depth += 1
        elif f[i] == '}':
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return None
