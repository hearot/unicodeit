# Development

The conversion tables in `unicodeit/data.py` are the single source for both languages.
`ts_src/data.ts` is generated from them, and `ts_src/replace.ts` is a port of
`unicodeit/replace.py`. Both implementations are tested against `tests/cases.json`, and against
`tests/cases_without_shortcuts.json` with the shortcuts turned off.

## Python

Needs [uv](https://docs.astral.sh/uv/).

```sh
uv sync
uv run pytest
uv run ruff check
uv run ruff format
uv run mypy
```

## TypeScript

Needs Node.js 22.18 or later.

```sh
npm install
npm run lint
npm run typecheck
npm test
npm run build
npm start        # serve the web page locally
```

## Add or change a symbol

1. Edit `unicodeit/data.py`. Entries are sorted by the length of the LaTeX command, longest first.
   Commands that are not standard LaTeX go in the tables of the shortcuts, and in the list in
   `unicodeit/shortcuts.py`, which is shown on the web page and in [shortcuts.md](shortcuts.md).
2. Add a case to `tests/cases.json`.
3. Run `uv run python -m unicodeit.export_data`.

## Release

1. Update the version in `unicodeit/__init__.py` and `package.json`, then run `npm install`.
2. Create a GitHub release. The workflow attaches the Python and npm packages to it.

To publish the web page at [unicodeit.hearot.it](https://unicodeit.hearot.it), run the *Pages* workflow.
The address is the custom domain in the repository's *Settings* → *Pages*, and `unicodeit.hearot.it` is a
`CNAME` record for `hearot.github.io`. The logo in `web/` is the one of
[unicodeitbot](https://github.com/hearot/unicodeitbot).
