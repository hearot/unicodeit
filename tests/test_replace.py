import json
from pathlib import Path

import pytest

import unicodeit

CASES = json.loads(Path(__file__).with_name('cases.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize(('latex', 'unicode'), CASES)
def test_replace(latex, unicode):
    assert unicodeit.replace(latex) == unicode


def test_version_matches_npm():
    package = json.loads((Path(__file__).parents[1] / 'package.json').read_text(encoding='utf-8'))
    assert package['version'] == unicodeit.__version__
