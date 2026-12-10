"""Input that is made to take long or to nest deeply is converted in linear time.

Before this was guaranteed, the first of these cases would not finish.
"""

import json
from pathlib import Path

import pytest

import unicodeit

HOSTILE = json.loads(Path(__file__).with_name('hostile.json').read_text(encoding='utf-8'))


@pytest.mark.parametrize('shortcuts', [True, False])
@pytest.mark.parametrize(
    ('parts', 'unchanged'), [case[1:] for case in HOSTILE], ids=[case[0] for case in HOSTILE]
)
def test_hostile(parts, unchanged, shortcuts):
    latex = ''.join(text * count for text, count in parts)
    unicode = unicodeit.replace(latex, shortcuts=shortcuts)
    if unchanged:
        assert unicode == latex


def test_too_deep_is_left_as_typed():
    assert unicodeit.replace('_{' * 40 + r'\alpha' + '}' * 40) == '_{' * 40 + 'α' + '}' * 40
    assert unicodeit.replace('_{' * 60 + r'\alpha' + '}' * 60) == '_{' * 60 + r'\alpha' + '}' * 60
