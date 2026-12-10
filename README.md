# UnicodeIt

[![Tests](https://github.com/hearot/unicodeit/actions/workflows/tests.yml/badge.svg)](https://github.com/hearot/unicodeit/actions/workflows/tests.yml)

Converts LaTeX tags to Unicode: `x_{i,j} \in \mathbb{R}` becomes `xᵢ,ⱼ ∈ ℝ`.

This is an updated fork of [svenkreiss/unicodeit](https://github.com/svenkreiss/unicodeit).
The packages on PyPI and npm and the page at [unicodeit.net](https://www.unicodeit.net) are
those of the original project. To get this version, install it from this repository.


## Examples

```
\alpha α, \beta β, \infty ∞       e^+ e⁺, \mu^- μ⁻               \exists ∃, \nexists ∄
\int ∫, \sum ∑, \partial ∂        \to →, p\bar{p} pp̅             \mathcal{H} ℋ, \mathbb{R} ℝ
\slash{\partial} ∂̸                \underline{x} x̲                \phone ☎, \checkmark ✓
\dot{x} ẋ, \ddot{x} ẍ             A^6 A⁶, m_0 m₀                 \Im ℑ, \Re ℜ, \hbar ℏ
\gamma γ, \Gamma Γ                \~{O} Õ                        \perp ⊥, \parallel ∥
\sfrac{3}{5} ⅗                    \therefore ∴, \because ∵       \subset ⊂, \supset ⊃
```

Formulas, text and chemistry:

| LaTeX | Unicode |
|---|---|
| `\lim_{x\to 0} \frac{\sin x}{x} = 1` | limₓ→₀ (sin x)/x = 1 |
| `\left(\frac{a+b}{2}\right)^2` | ((a+b)/2)² |
| `\frac{1}{2}mv^2` | ½mv² |
| `\sqrt{x^2+1}` | √(x²+1) |
| `\mathbb{Hello}` | ℍ𝕖𝕝𝕝𝕠 |
| `perch\'e, 3--5` | perché, 3–5 |
| `\ce{SO4^2- + Ba^2+ -> BaSO4 v}` | SO₄²⁻ + Ba²⁺ → BaSO₄ ↓ |

A hyphen becomes a minus sign in `a-b`, but not in a word like `e-mail`: one of its
parts needs at least three letters.

Anything without a Unicode equivalent stays as it is: `x_{abc}` is not converted, because
there are no subscript letters *b* and *c*.


## Install

Installing from the repository needs [git](https://git-scm.com).

### Command line

Run it once without installing it, with [uv](https://docs.astral.sh/uv/):

```sh
uvx --from git+https://github.com/hearot/unicodeit unicodeit '\alpha'
```

Or install the `unicodeit` command, with uv or [pipx](https://pipx.pypa.io):

```sh
uv tool install git+https://github.com/hearot/unicodeit
pipx install git+https://github.com/hearot/unicodeit
```

### Python

Needs Python 3.11 or later.

```sh
pip install git+https://github.com/hearot/unicodeit    # in a virtual environment
uv add git+https://github.com/hearot/unicodeit         # in a uv project
```

As a dependency in `pyproject.toml` or `requirements.txt`:

```
unicodeit @ git+https://github.com/hearot/unicodeit
```

To stay on one version, add a commit at the end of the address: `...unicodeit@<commit>`.

### JavaScript and TypeScript

Needs Node.js 22.18 or later.

```sh
npm install --allow-git=root github:hearot/unicodeit
```

`--allow-git=root` is there because npm 12 and later do not install packages from git by default.


## Use

On the command line:

```sh
unicodeit '\alpha'
```

In Python:

```py
import unicodeit

print(unicodeit.replace(r'\alpha'))
```

In JavaScript or TypeScript:

```js
import { replace } from 'unicodeit';

console.log(replace('\\alpha'));
```

`replace` can be given text that is not trusted, like the messages a bot receives. It takes time in
proportion to the length of the text, whatever is in it, and it does not fail on deep nesting: what
is nested more than 50 levels deep is left as it was typed.


## Mac Automator

Create your own Automator Workflow:

* Install the command with `uv tool install` or `pipx install` as shown above.
  `which unicodeit` tells where it is.
* Create a new "Quick Action" (might also be labeled as "Service").
* At the top, leave the defaults: "Service receives *selected text* in *any application*"
* Select the checkmark "output replaces selected text".
* Add the action "Run Shell Script".
* From dropdown, select to "pass in: as arguments".
* The command is `"$HOME/.local/bin/unicodeit" "$1"`, with the path from the first step.
* It should look something like this, with that command in place of the one in the picture:

![automator script](docs/automator.png)

To set a keyboard shortcut, go to `System Settings` → `Keyboard` → `Keyboard Shortcuts…` →
`Services` → `Text` → `UnicodeItAction`.
Choose a keyboard shortcut like `Command+Option+Shift U`.

Now you are all set to use your new keyboard shortcut in many apps, like here in Keynote:

![keynote_demo](docs/unicodeit_demo.gif)


## Development

See [docs/dev.md](docs/dev.md).


## Credits and license

Created by [Sven Kreiss](https://www.svenkreiss.com) and
[Kyle Cranmer](https://theoryandpractice.org). [MIT license](LICENSE).
Some symbols come from [unimathsymbols](http://milde.users.sourceforge.net/LUCR/Math/data/unimathsymbols.txt),
under the [LPPL](LICENSE.LPPL).
