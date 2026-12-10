"""The list of the shortcuts, for the web page and `docs/shortcuts.md`."""

from .replace import SHORTCUT_SYMBOLS, SHORTHANDS, replace

# The shortcuts by topic, in the way they are used.
EXAMPLES = {
    'Sets of numbers and blackboard bold': r"""
        \NN \natnums \ZZ \QQ \RR \Reals \reals \real \CC \Complex \cnums \FF \F \HH \H \KK \K
        \PP \EE \E \A \DD \OO \TT \RP \CP \KP
    """,
    'Letters': r'\cal{L} \scr{L} \mc{L} \bb{R} \mf{g}',
    'Symbols': r"""
        \eps \veps \vphi \vtheta \thetasym \empty \exist \part \ang \alef \alefsym \weierp \image
        \half \quarter x\inv \qed \bull \sect \Dagger \clubs \diamonds \hearts \spades
    """,
    'Operations and relations': r"""
        \plusmn \cross \cp \crossproduct \sdot \vdot \dotproduct \tensor \defeq \iso \isom \lsim
        \gsim \isin \sub \sube \supe \union \inter \sm
    """,
    'Arrows': r"""
        \larr \from \rarr \harr \lrarr \uarr \darr \lArr \Larr \rArr \Rarr \To \hArr \Harr \lrArr
        \Lrarr \uArr \Uarr \dArr \Darr \into \onto
    """,
    'Brackets': r"""
        \abs{x} \Abs{x} \vqty{x} \absolutevalue{x} \norm{x} \Norm{x} \floor{x} \Floor{x} \ceil{x}
        \Ceil{x} \set{x} \Set{x} \Bqty{x} \pqty{x} \qty(x) \quantity(x) \bqty{x} \lang \rang
        \inner{x}{y} \order{x^2} \eval{f}_a^b \evaluated{f}_a^b
    """,
    'Quantum mechanics': r"""
        \bra{a} \ket{b} \bra{a}\ket{b} \braket{a}{b} \ip{a}{b} \innerproduct{a}{b}
        \expval{A} \ev{A} \expectationvalue{A} \braket{A} \ip{A} \innerproduct{A}
        \expval{A}{a} \ev{A}{a} \expectationvalue{A}{a}
        \mel{a}{A}{b} \matrixel{a}{A}{b} \matrixelement{a}{A}{b}
        \ketbra{a}{b} \dyad{a}{b} \outerproduct{a}{b} \ketbra{a} \dyad{a} \outerproduct{a}
        \comm{A}{B} \commutator{A}{B} \acomm{A}{B} \anticommutator{A}{B} \pb{A}{B} \poissonbracket{A}{B}
    """,
    'Derivatives': r"""
        \dv{f}{x} \derivative{f}{x} \dv[2]{f}{x} \dv{x} \pdv{f}{x} \partialderivative{f}{x}
        \pdv{f}{x}{y} \fdv{F}{g} \functionalderivative{F}{g}
    """,
    'Vectors': r"""
        \vb{v} \vectorbold{v} \va{v} \vectorarrow{v} \vu{v} \vectorunit{v}
        \grad \gradient \divergence \curl \laplacian
    """,
    'Names of operators': r"""
        \argmax \argmin \Aut \char \coker \colim \Cov \csch \diag \diam \dist \End \erf \Ext \Gal \GL
        \Hom \id \im \Ind \lcm \ord \Proj \PV \pv \rank \Res \sech \sgn \sinc \SL \SO \Span \Spec \SU
        \supp \Sym \Tor \Tr \tr \Var \vol
    """,
}


def shortcut_groups() -> list[tuple[str, list[tuple[list[str], str]]]]:
    """Return the shortcuts by topic. Those that become the same are together."""
    groups = []
    for title, examples in EXAMPLES.items():
        rows: dict[str, list[str]] = {}
        for latex in examples.split():
            rows.setdefault(replace(latex), []).append(latex)
        groups.append((title, [(latex, unicode) for unicode, latex in rows.items()]))
        if title == 'Letters':
            groups[-1][1].extend(_letters())
    return groups


def _letters() -> list[tuple[list[str], str]]:
    """Return the shorthands for the letters of an alphabet, each alphabet at once."""
    rows: dict[str, list[str]] = {}
    for prefix, _, letters in SHORTHANDS:
        for case in (str.isupper, str.islower):
            names = [prefix + letter for letter in letters if case(letter)]
            unicode = ''.join(SHORTCUT_SYMBOLS.get(name, '') for name in names)
            if unicode:
                rows.setdefault(unicode, []).append(f'{names[0]}…{names[-1]}')
    return [(latex, unicode) for unicode, latex in rows.items()]
