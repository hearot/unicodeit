# Copyright (c) 2010 Sven Kreiss, Kyle Cranmer
"""Convert LaTeX to Unicode with a single left-to-right scan.

`ts_src/replace.ts` is a port of this module. Keep them in sync: both are tested
against `tests/cases.json`.

Anything that has no faithful Unicode equivalent is left as it was typed.

The input is not trusted: whatever is in it, the conversion takes linear time and a
bounded number of stack frames.
"""

import re
import string
import unicodedata
from dataclasses import dataclass, field

from .data import (
    ALPHABET_ALIASES,
    BOLD_MARKS,
    COMBININGMARKS,
    DERIVATIVES,
    OPERATORS,
    REPLACEMENTS,
    SHORTCUT_ALPHABETS,
    SHORTCUT_OPERATORS,
    SHORTCUTS,
    SUBSUPERSCRIPTS,
    TEMPLATES,
)

COMMAND = re.compile(r'\\[A-Za-z]+')
ACCENT = re.compile(r'\\[\'`^"~=.]')
UNCONVERTED = re.compile(r'[\\{}]')
BRACE = re.compile(r'\\.|[{}]', re.DOTALL)

# How deep groups and arguments can be nested. What is deeper is left as it was typed.
MAX_DEPTH = 50

# How long an argument can be for a command to write it twice, like \ketbra{a}, and how
# long the order of a derivative can be. Without a limit, nesting such commands would
# double the length of the result at every level.
MAX_REPEATED = 32

SYMBOLS = dict(REPLACEMENTS + OPERATORS)
SHORTCUT_SYMBOLS = dict(SHORTCUTS + SHORTCUT_OPERATORS)
MAX_KEY_LENGTH = max(len(latex) for latex in SYMBOLS | SHORTCUT_SYMBOLS)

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

# What a command makes of its arguments, by how many it is given.
TEMPLATE_BODIES: dict[str, dict[int, str]] = {}
for _latex, _body in TEMPLATES:
    TEMPLATE_BODIES.setdefault(_latex, {})[max(map(int, re.findall(r'#(\d)', _body)))] = _body

DERIVATIVE_SIGNS = dict(DERIVATIVES)
BOLD_MARK_COMMANDS = dict(BOLD_MARKS)

# Commands of the physics package that can be followed by a star, which changes nothing here.
STARRED_COMMANDS = {r'\operatorname', r'\vb', r'\vectorbold', *BOLD_MARK_COMMANDS}

# \bra{a}\ket{b} is written with one bar.
BRAS = {r'\bra'}
KETS = {r'\ket'}

FRACTIONS = {r'\frac', r'\dfrac', r'\tfrac', r'\cfrac', r'\sfrac', r'\nicefrac'}
FRACTION_SLASH = chr(0x2044)
VULGAR_FRACTIONS = {
    tuple(re.findall(r'\d+', latex)): char for latex, char in REPLACEMENTS if latex.startswith(r'\sfrac')
}
VULGAR_CHARS = {char: '/'.join(parts) for parts, char in VULGAR_FRACTIONS.items()}

MINUS = chr(0x2212)
PARTIAL = chr(0x2202)
DELTA = chr(0x03B4)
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
    for alias, name in ALPHABET_ALIASES + SHORTCUT_ALPHABETS:
        alphabets[alias] = alphabets[name]
    return alphabets


ALPHABETS = _alphabets()

ARGUMENT_COMMANDS = {
    *MARKS,
    *(ALPHABETS.keys() - dict(SHORTCUT_ALPHABETS)),
    *TEXT_COMMANDS,
    *SCRIPT_COMMANDS,
    *FRACTIONS,
    *(r'\sqrt', r'\pmod', r'\ce'),
}
SHORTCUT_ARGUMENT_COMMANDS = {
    *dict(SHORTCUT_ALPHABETS),
    *TEMPLATE_BODIES,
    *DERIVATIVE_SIGNS,
    *BOLD_MARK_COMMANDS,
}

# Short names for one letter of an alphabet, like \cL for \mathcal{L}, \bR for \mathbb{R}
# and \fg for \mathfrak{g}. After \c and \b the letter is a capital: \cr and \bf are not letters.
SHORTHANDS = (
    (r'\cal', r'\mathcal', string.ascii_letters),
    (r'\scr', r'\mathcal', string.ascii_letters),
    (r'\bb', r'\mathbb', string.ascii_letters),
    (r'\frak', r'\mathfrak', string.ascii_letters),
    (r'\c', r'\mathcal', string.ascii_uppercase),
    (r'\b', r'\mathbb', string.ascii_uppercase),
    (r'\f', r'\mathfrak', string.ascii_letters),
)
_TAKEN = {*SYMBOLS, *ARGUMENT_COMMANDS, *SHORTCUT_ARGUMENT_COMMANDS, r'\fi'}
for _prefix, _name, _letters in SHORTHANDS:
    for _letter in _letters:
        _latex = _prefix + _letter
        if _letter in ALPHABETS[_name] and _latex not in _TAKEN:
            SHORTCUT_SYMBOLS.setdefault(_latex, ALPHABETS[_name][_letter])


@dataclass(frozen=True)
class _Commands:
    """The commands that are converted."""

    symbols: dict[str, str]  # what those without arguments become
    with_arguments: set[str]
    spaced: set[str]  # those that are separated from what is next to them


COMMANDS = _Commands(SYMBOLS, ARGUMENT_COMMANDS, SPACED_COMMANDS)
COMMANDS_AND_SHORTCUTS = _Commands(
    SYMBOLS | SHORTCUT_SYMBOLS,
    ARGUMENT_COMMANDS | SHORTCUT_ARGUMENT_COMMANDS,
    SPACED_COMMANDS | {latex for latex, _ in SHORTCUT_OPERATORS},
)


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
            rf'{root}*(?:{number}|{char}){script}*(?:\(\))?|\(\){script}*|[d{PARTIAL}{DELTA}]{char}{script}*'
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


@dataclass
class _Context:
    """What is known about the string that is being converted.

    It keeps the conversion from doing the same work more than once.
    """

    depth: int
    commands: _Commands
    braces: dict[int, int]  # where the group that opens at an index closes
    # The arguments that are converted already, by where they start. A command that cannot
    # be converted leaves its arguments in the text. Converting them again would take
    # exponential time when such commands are nested.
    converted: dict[int, tuple[str, int]] = field(default_factory=dict)
    missing: set[str] = field(default_factory=set)  # see _find
    compound: tuple[int, int, bool] = (0, 0, False)  # see _is_in_word


def replace(f: str, *, shortcuts: bool = True) -> str:
    """Replace the LaTeX expressions in `f` with Unicode characters.

    Without `shortcuts`, only standard commands are converted: those that many preambles and
    packages define, like \\RR and \\abs{x}, are left as they were typed.
    """
    return _replace(f, 0, COMMANDS_AND_SHORTCUTS if shortcuts else COMMANDS)


def _replace(f: str, depth: int, commands: _Commands) -> str:
    """Convert `f`, which is nested `depth` levels deep in the input."""
    if depth > MAX_DEPTH:
        return f
    context = _Context(depth, commands, _match_braces(f))
    out: list[str] = []
    previous = ''  # the source of the last element of out
    i = 0
    while i < len(f):
        command = COMMAND.match(f, i)
        source = command.group() if command else f[i]
        text, i = context.converted.get(i) or _convert_next(f, i, context)
        if not text:
            continue
        if out:
            out[-1], text = _separate(previous, out[-1], source, text, commands)
        out.append(text)
        previous = source
    return ''.join(out)


def _convert_part(f: str, start: int, end: int, context: _Context) -> str:
    """Convert the part of `f` from `start` to `end`, which is nested one level deeper."""
    return _replace(f[start:end], context.depth + 1, context.commands)


def _separate(previous: str, left: str, source: str, right: str, commands: _Commands) -> tuple[str, str]:
    """Return `left` and `right` such that they can be put next to each other."""
    is_script = source in SCRIPTS
    if _is_fraction(previous, left) and (
        is_script or (not _is_number(left) and (right[0] == '(' or right[0].isalnum()))
    ):
        left = f'({left})'
    if _is_fraction(source, right) and '/' in right and left[-1].isalnum():
        right = f'({right})'
    if previous in BRAS and source in KETS and left[-1] == '|' and right[0] == '|':
        right = right[1:]

    if (source in commands.spaced and (left[-1].isalnum() or left[-1] in ')]')) or (
        previous in commands.spaced and not is_script and right[0].isalnum()
    ):
        right = ' ' + right
    return left, right


def _is_fraction(source: str, text: str) -> bool:
    is_fraction = source in FRACTIONS or source in DERIVATIVE_SIGNS or source == r'\sqrt'
    return is_fraction and not text.startswith('\\')


def _is_number(text: str) -> bool:
    """Whether `text` is a fraction that consists of fraction characters."""
    return text in VULGAR_CHARS or FRACTION_SLASH in text


def _convert_next(f: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert what starts at `i`. Return the result and where to continue."""
    if f[i] in SCRIPTS:
        return _convert_script(f, i, context)
    if f[i] == '-':
        return _convert_hyphens(f, i, context)

    commands = context.commands
    command = COMMAND.match(f, i)
    for length in range(min(MAX_KEY_LENGTH, len(f) - i), 0, -1):
        latex = f[i : i + length]
        # A command ends where its letters end: \le must not match in \left.
        if command and (i + length < command.end() or latex in commands.with_arguments):
            break
        if latex in commands.symbols:
            end = i + length
            if command and not commands.symbols[latex]:
                end = _skip_spaces(f, end)
            return commands.symbols[latex], end

    if command:
        return _convert_command(f, command.group(), command.end(), context)
    accent = ACCENT.match(f, i)
    if accent:
        return _convert_mark(f, accent.group(), accent.end(), context)
    if f.startswith('``', i):
        end = _find(f, "''", i + 2, context)
        if end >= 0:
            return chr(0x201C) + _convert_part(f, i + 2, end, context) + chr(0x201D), end + 2
    return f[i], i + 1


def _convert_inner(f: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert what starts at `i` as the argument of a command, unless that is done already."""
    if i not in context.converted:
        if context.depth >= MAX_DEPTH:
            return f[i], i + 1
        context.depth += 1
        context.converted[i] = _convert_next(f, i, context)
        context.depth -= 1
    return context.converted[i]


def _find(f: str, text: str, i: int, context: _Context) -> int:
    """Return where `text` is in `f` from `i` on, without searching again for what is not there."""
    if text in context.missing:
        return -1
    index = f.find(text, i)
    if index < 0:
        context.missing.add(text)
    return index


def _convert_command(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the command `latex`, whose arguments start at `i`."""
    if latex not in context.commands.with_arguments:
        return latex, i
    if latex in MARKS:
        return _convert_mark(f, latex, i, context)
    if latex in FRACTIONS:
        return _convert_fraction(f, latex, i, context)
    if latex == r'\sqrt':
        return _convert_root(f, latex, i, context)
    if latex == r'\ce':
        end = context.braces.get(i)
        if end is None or context.depth >= MAX_DEPTH:
            return latex, i
        return _convert_formula(f[i + 1 : end], context.depth + 1, context.commands), end + 1
    if latex in TEMPLATE_BODIES:
        return _convert_template(f, latex, i, context)
    if latex in DERIVATIVE_SIGNS:
        return _convert_derivative(f, latex, i, context)

    start = i + 1 if latex in STARRED_COMMANDS and f.startswith('*', i) else i
    argument = _argument(f, start, context)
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
    if latex in BOLD_MARK_COMMANDS:
        bold = _to_alphabet(content, ALPHABETS[r'\mathbf'])
        return _add_mark(bold, MARKS[BOLD_MARK_COMMANDS[latex]]), end
    return _to_alphabet(content, ALPHABETS[latex]), end


def _convert_template(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the command `latex`, whose arguments start at `i`, to the text it stands for."""
    bodies = TEMPLATE_BODIES[latex]
    end = i + 1 if f.startswith('*', i) else i
    arguments: list[str] = []
    while len(arguments) < max(bodies):
        # The arguments that the command can do without are in braces, right after the others.
        if len(arguments) >= min(bodies) and not f.startswith('{', end):
            break
        argument = _argument(f, end, context)
        if not argument:
            break
        arguments.append(argument[0])
        end = argument[1]

    body = bodies.get(len(arguments))
    if body is None:
        return latex, i
    for number, content in enumerate(arguments, 1):
        if body.count(f'#{number}') > 1 and len(content) > MAX_REPEATED:
            return latex, i
    return re.sub(r'#(\d)', lambda match: arguments[int(match[1]) - 1], body), end


def _convert_derivative(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the derivative `latex`, whose arguments start at `i`, to a fraction.

    The arguments are an order in brackets, what is derived and one or two variables.
    Only the first variable is needed.
    """
    sign = DERIVATIVE_SIGNS[latex]
    start = i + 1 if f.startswith('*', i) else i
    order = ''
    if f.startswith('[', start):
        close = f.find(']', start, start + MAX_REPEATED + 2)
        if close < 0:
            return latex, i
        order = _to_script(_convert_part(f, start + 1, close, context).strip(), '^') or ''
        if not order:
            return latex, i
        start = close + 1

    arguments: list[str] = []
    end = start
    while len(arguments) < 3:
        if arguments and not f.startswith('{', end):
            break
        argument = _argument(f, end, context)
        if not argument:
            break
        arguments.append(_tidy(argument[0]))
        end = argument[1]
    if not arguments or not all(arguments):
        return latex, i

    variables = arguments[1:] or arguments
    if len(variables) > 1:
        order = order or SCRIPTS['^'][str(len(variables))]
    over = sign + order + (_enclose(arguments[0], DENOMINATOR) if len(arguments) > 1 else '')
    under = ''.join(sign + _enclose(variable, RADICAND) for variable in variables)
    if len(variables) == 1:
        under += order
    return over + '/' + _enclose(under, DENOMINATOR), end


def _argument(f: str, i: int, context: _Context) -> tuple[str, int] | None:
    """Convert the argument at `i`: a group or the next letter, digit or command."""
    i = _skip_spaces(f, i)
    if i == len(f):
        return None
    if f[i] == '{':
        end = context.braces.get(i)
        if end is None:
            return None
        if i not in context.converted:
            content = _convert_part(f, i + 1, end, context)
            context.converted[i] = (f'{{{content}}}', end + 1)
        return context.converted[i][0][1:-1], end + 1
    if f[i].isalnum() or f[i] == '\\':
        text, end = _convert_inner(f, i, context)
        return None if UNCONVERTED.search(text) else (text, end)
    return None


def _convert_hyphens(f: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the hyphens at `i` to a minus or a dash, unless they are part of a word."""
    end = i
    while end < len(f) and f[end] == '-':
        end += 1
    count = end - i
    if count > 3:  # a line
        return f[i:end], end
    if count > 1:
        return chr(0x2013 if count == 2 else 0x2014), end
    return '-' if _is_in_word(f, i, context) else MINUS, end


def _is_in_word(f: str, i: int, context: _Context) -> bool:
    """Whether the hyphen at `i` is in a compound like `e-mail`, and not in `a-b`.

    To be a word and not a formula, some part of it needs at least three letters.
    The compound is kept for its other hyphens.
    """
    start, end, is_word = context.compound
    if not start <= i < end:
        start = i
        while start > 0 and (f[start - 1].isalnum() or f[start - 1] == '-'):
            start -= 1
        command = COMMAND.match(f, start - 1) if start > 0 else None
        if command:
            start = command.end()
        end = i + 1
        while end < len(f) and (f[end].isalnum() or f[end] == '-'):
            end += 1
        parts = ''.join(char if char.isalpha() else ' ' for char in f[start:end]).split()
        is_word = any(len(part) > 2 or part in ('st', 'nd', 'rd', 'th') for part in parts)
        context.compound = (start, end, is_word)
    return is_word and start < i < end - 1 and '-' not in (f[i - 1], f[i + 1])


def _convert_script(f: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the sub- or superscript that starts at `i`."""
    script = f[i]
    start = i + 1
    if start == len(f):
        return script, start

    if f[start] == '{':
        end = context.braces.get(start)
        if end is None:
            return script, start
        content = _convert_part(f, start + 1, end, context)
        converted = _to_script(content, script)
        return converted or f'{script}{{{content}}}', end + 1

    if f[start] == '\\':
        content, end = _convert_inner(f, start, context)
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


def _convert_mark(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the command `latex`, whose argument starts at `i`, to a combining mark."""
    symbols = context.commands.symbols
    is_accent = ACCENT.fullmatch(latex) is not None
    start = i if is_accent else _skip_spaces(f, i)

    if f.startswith('{', start):
        end = context.braces.get(start)
        if end is None:
            return latex, i
        content = _convert_part(f, start + 1, end, context)
        if not content:
            return symbols.get(latex, latex + '{}'), end + 1
        if UNCONVERTED.search(content):
            return f'{latex}{{{content}}}', end + 1
        return _add_mark(content, MARKS[latex]), end + 1

    if symbols.get(latex, MARKS[latex]) != MARKS[latex]:  # only a mark when it has braces
        return symbols[latex], i

    # Without braces, the argument is the next letter, digit or command.
    # A negated symbol can be anything that is not part of the syntax.
    if start < len(f) and (
        (f[start].isalpha() if is_accent else f[start].isalnum())
        or f[start] == '\\'
        or (latex == r'\not' and f[start] not in '}_^$&')
    ):
        content, end = _convert_inner(f, start, context)
        if content and not UNCONVERTED.search(content):
            return _add_mark(content, MARKS[latex]), end

    return symbols.get(latex, latex), i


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


def _convert_fraction(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the fraction `latex`, whose arguments start at `i`."""
    numerator = _argument(f, i, context)
    denominator = _argument(f, numerator[1], context) if numerator else None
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


def _convert_root(f: str, latex: str, i: int, context: _Context) -> tuple[str, int]:
    """Convert the root `latex`, whose arguments start at `i`."""
    start = i
    index = ''
    if f.startswith('[', i):
        close = _find(f, ']', i, context)
        if close < 0:
            return SYMBOLS[latex], i
        index = _convert_part(f, i + 1, close, context)
        start = close + 1

    sign = ROOTS.get(index.strip())
    if sign is None:
        raised = _to_script(index.strip(), '^')
        if raised is None:
            return f'{latex}[{index}]', start  # the index is not converted again
        sign = raised + ROOTS['']

    argument = _argument(f, start, context)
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


def _convert_formula(f: str, depth: int, commands: _Commands) -> str:
    """Convert the chemical formula `f`, in the notation of mhchem."""
    context = _Context(depth, commands, _match_braces(f))
    out: list[str] = []
    before = ''  # the last character of out
    i = 0
    while i < len(f):
        after = f[i + 1 : i + 2]
        is_first = before in ('', ' ')
        follows_atom = before.isalpha() or before in (')', ']')

        if arrow := REACTION_ARROW.match(f, i):
            text, i = REACTION_ARROWS[arrow.group()], arrow.end()
        elif charge := CHARGE.match(f, i):
            text, i = _to_script(charge.group()[1:], '^') or charge.group(), charge.end()
        elif f[i] in 'v^' and is_first and after in ('', ' '):
            text, i = chr(0x2193 if f[i] == 'v' else 0x2191), i + 1
        elif f[i] in '_^\\':
            text, i = context.converted.get(i) or _convert_next(f, i, context)
        elif follows_atom and (number := COUNT.match(f, i)):
            text, i = _to_script(number.group(), '_') or number.group(), number.end()
        elif number := COEFFICIENT.match(f, i):
            text, i = number.group(), number.end()
        elif before.isalnum() and (adduct := ADDUCT.match(f, i)):
            text, i = chr(0xB7), adduct.end()
        elif f[i] in '+-' and not is_first and (f[i] == '+' or after in ('', *' )],')):
            text, i = SCRIPTS['^'][f[i]], i + 1
        elif f[i] in '{}':
            text, i = context.converted.get(i) or ('', i + 1)
        else:
            text, i = {'-': chr(0x2013), '#': chr(0x2261)}.get(f[i], f[i]), i + 1

        if text:
            out.append(text)
            before = text[-1]
    return ''.join(out)


def _skip_spaces(f: str, i: int) -> int:
    while i < len(f) and f[i] == ' ':
        i += 1
    return i


def _match_braces(f: str) -> dict[int, int]:
    """Return the index of the closing brace for every opening brace of `f` that has one."""
    closing: dict[int, int] = {}
    opened: list[int] = []
    for brace in BRACE.finditer(f):
        if brace.group() == '{':
            opened.append(brace.start())
        elif brace.group() == '}' and opened:
            closing[opened.pop()] = brace.start()
    return closing
