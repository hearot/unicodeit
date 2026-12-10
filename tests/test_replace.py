import json
from pathlib import Path

import pytest

import unicodeit

CASES = json.loads(Path(__file__).with_name('cases.json').read_text(encoding='utf-8'))
CASES_WITHOUT_SHORTCUTS = json.loads(
    Path(__file__).with_name('cases_without_shortcuts.json').read_text(encoding='utf-8')
)


@pytest.mark.parametrize(('latex', 'unicode'), CASES)
def test_replace(latex, unicode):
    assert unicodeit.replace(latex) == unicode
    assert unicodeit.replace(latex, shortcuts=True) == unicode


@pytest.mark.parametrize(('latex', 'unicode'), CASES_WITHOUT_SHORTCUTS)
def test_replace_without_shortcuts(latex, unicode):
    assert unicodeit.replace(latex, shortcuts=False) == unicode


def test_version_matches_npm():
    package = json.loads((Path(__file__).parents[1] / 'package.json').read_text(encoding='utf-8'))
    assert package['version'] == unicodeit.__version__
