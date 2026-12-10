<div align="center">

<a href="https://unicodeit.hearot.it"><img src="./web/logo.svg" alt="" width="128" height="128"></a>

<h1>unicodeit</h1>

**Converts LaTeX tags to Unicode: `x_{i,j} \in \mathbb{R}` becomes `xᵢ,ⱼ ∈ ℝ`.**

[![Tests](https://img.shields.io/github/actions/workflow/status/hearot/unicodeit/tests.yml?branch=main&style=flat-square&label=tests)](https://github.com/hearot/unicodeit/actions/workflows/tests.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-0062e0?style=flat-square)](./LICENSE)

[**Try it online**](https://unicodeit.hearot.it) · [Telegram bot](https://t.me/unicodeitbot) · [Examples](#-examples) · [Install](#-install) · [Use](#-use)

</div>

> [!IMPORTANT]
> This is an updated fork of [svenkreiss/unicodeit](https://github.com/svenkreiss/unicodeit). The packages on [PyPI](https://pypi.org/project/unicodeit/) and npm and the page at [unicodeit.net](https://www.unicodeit.net) are those of the original project. To get this version, install it from this repository: do not run `pip install unicodeit`.

Use it without installing anything:

- **On the web**: type LaTeX at [unicodeit.hearot.it](https://unicodeit.hearot.it) and copy the result.
- **On Telegram**: type `@unicodeitbot \alpha` in any chat, or send some LaTeX to [@unicodeitbot](https://t.me/unicodeitbot). Its code is at [hearot/unicodeitbot](https://github.com/hearot/unicodeitbot).


## ✨ Examples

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

Shortcuts that many preambles define, and the commands of the `physics` package:

| LaTeX | Unicode |
|---|---|
| `f: \NN \to \RR`, `\SL_2(\ZZ)`, `\CP^1` | f: ℕ → ℝ, SL₂(ℤ), ℂℙ¹ |
| `\cL`, `\bR`, `\fg`, `\calM`, `\bbZ`, `\frakm` | ℒ, ℝ, 𝔤, ℳ, ℤ, 𝔪 |
| `\eps`, `A \sm B`, `A\inv`, `x \defeq y` | ε, A ∖ B, A⁻¹, x ≔ y |
| `\abs{x}`, `\norm{v}`, `\floor{x}`, `\set{x \mid x > 0}` | \|x\|, ‖v‖, ⌊x⌋, {x ∣ x > 0} |
| `\bra{\psi}\ket{\phi}`, `\mel{a}{H}{b}`, `\comm{A}{B}` | ⟨ψ\|ϕ⟩, ⟨a\|H\|b⟩, [A, B] |
| `\dv{f}{x}`, `\pdv[2]{u}{t}`, `\pdv{f}{x}{y}` | df/dx, ∂²u/∂t², ∂²f/(∂x∂y) |
| `\curl \vb{B}`, `\laplacian \phi`, `\va{r}` | ∇× 𝐁, ∇² ϕ, 𝐫⃗ |
| `\Hom(A, B)`, `\tr A`, `\argmax_x f` | Hom(A, B), tr A, arg maxₓ f |
| `A \sube B`, `\rArr`, `\Reals` | A ⊆ B, ⇒, ℝ |

The names of such shortcuts are not standard, so the most common meaning is taken: `\PP` is ℙ
and `\bR` is ℝ. `\AA` and `\SS` keep their meaning in LaTeX, Å and ẞ.

See [all the shortcuts](docs/shortcuts.md). They can be [turned off](#without-the-shortcuts), so that
`\RR` is left as it was typed.

A hyphen becomes a minus sign in `a-b`, but not in a word like `e-mail`: one of its
parts needs at least three letters.

Anything without a Unicode equivalent stays as it is: `x_{abc}` is not converted, because
there are no subscript letters *b* and *c*.


## 📦 Install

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


## 🚀 Use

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

### Without the shortcuts

The [shortcuts](docs/shortcuts.md) are converted unless they are turned off:

```sh
unicodeit --no-shortcuts '\alpha \in \RR'
```

```py
unicodeit.replace(r'\alpha \in \RR', shortcuts=False)
```

```js
replace('\\alpha \\in \\RR', { shortcuts: false });
```

All of these give `α ∈ \RR`. The web page has a switch for it.

### Untrusted text

`replace` can be given text that is not trusted, like the messages a bot receives. It takes time in
proportion to the length of the text, whatever is in it, and it does not fail on deep nesting: what
is nested more than 50 levels deep is left as it was typed.


## 🛠️ Development

See [docs/dev.md](docs/dev.md).


## 📄 Credits and license

Created by [Sven Kreiss](https://www.svenkreiss.com) and
[Kyle Cranmer](https://theoryandpractice.org). This fork is updated and maintained by
[hearot](https://github.com/hearot). Released under the [MIT License](LICENSE).
Some symbols come from [unimathsymbols](http://milde.users.sourceforge.net/LUCR/Math/data/unimathsymbols.txt),
under the [LPPL](LICENSE.LPPL).
The web page uses [Computer Modern Unicode](https://cm-unicode.sourceforge.io), under the
[OFL](web/fonts/LICENSE).
