import subprocess
import sys

import pytest


@pytest.mark.parametrize('module', ['unicodeit', 'unicodeit.cli'])
@pytest.mark.parametrize(
    ('args', 'output'),
    [
        (['\\Sigma'], 'Σ'),
        (['\\alpha', '\\beta'], 'α β'),
        (['\\RR', '\\alpha'], 'ℝ α'),
        (['--no-shortcuts', '\\RR', '\\alpha'], '\\RR α'),
        (
            ['def\\Sigma_{01234}abc\\alpha_{567}ggg\\beta_{1234}lll "\\Sigma e_0 e^3"'],
            'defΣ₀₁₂₃₄abcα₅₆₇gggβ₁₂₃₄lll "Σ e₀ e³"',
        ),
        (['def^{01234}abc\\alpha^{567abc} "\\:) \\:G"'], 'def⁰¹²³⁴abcα⁵⁶⁷ᵃᵇᶜ "☺ ㋡"'),
        (['a_{\\beta\\gamma\\varphi\\rho\\chi}'], 'aᵦᵧᵩᵨᵪ'),
        (
            ['m^{ABDEGHIJKLMNOPRTUWabcdefghiklmnoprstuvwxyz\\beta\\gamma\\delta\\varphi\\chi<>}'],
            'mᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁᵂᵃᵇᶜᵈᵉᶠᵍʰⁱᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᵝᵞᵟᵠᵡ˂˃',
        ),
    ],
)
def test_cli(module, args, output):
    r = subprocess.check_output([sys.executable, '-m', module, *args])
    assert r.decode('utf-8').rstrip('\r\n') == output
