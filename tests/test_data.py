import re

import unicodeit
from unicodeit.shortcuts import EXAMPLES


def test_order_replacements():
    expr_length = float('inf')
    for l, _ in unicodeit.data.REPLACEMENTS:
        assert len(l) <= expr_length
        expr_length = len(l)


def test_shortcuts_are_apart():
    shortcuts = {l for l, _ in unicodeit.data.SHORTCUTS + unicodeit.data.SHORTCUT_OPERATORS}
    standard = {l for l, _ in unicodeit.data.REPLACEMENTS + unicodeit.data.OPERATORS}
    # the only commands whose meaning depends on whether the shortcuts are on
    assert shortcuts & standard == {'\\lang', '\\rang', '\\DD'}


def test_every_shortcut_is_listed():
    data = unicodeit.data
    shortcuts = {
        l
        for table in (
            *(data.SHORTCUTS, data.SHORTCUT_OPERATORS, data.SHORTCUT_ALPHABETS),
            *(data.TEMPLATES, data.DERIVATIVES, data.BOLD_MARKS),
        )
        for l, _ in table
    }
    assert set(re.findall(r'\\[A-Za-z]+', ''.join(EXAMPLES.values()))) == shortcuts


def test_order_subsuperscripts():
    expr_length = float('inf')
    for l, _ in unicodeit.data.SUBSUPERSCRIPTS:
        assert len(l) <= expr_length
        expr_length = len(l)


def test_order_combiningmarks():
    expr_length = float('inf')
    for l, _ in unicodeit.data.COMBININGMARKS:
        assert len(l) <= expr_length
        expr_length = len(l)


def test_incomplete_combiningmark():
    assert unicodeit.replace('\\breve{') == '\\breve{'
