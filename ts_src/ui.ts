import {
  combiningmarks, derivatives, operators, replacements, shortcutOperators, shortcuts, templates,
} from './data.ts';
import { replace } from './replace.ts';
import { shortcutGroups } from './shortcuts.ts';

const MAX_SUGGESTIONS = 15;

const latexInput = document.querySelector<HTMLInputElement>('#latexInput')!;
const unicodeOutput = document.querySelector<HTMLInputElement>('#unicodeOutput')!;
const permalink = document.querySelector<HTMLAnchorElement>('#permalink')!;
const copyButton = document.querySelector<HTMLButtonElement>('#copy')!;
const shortcutsToggle = document.querySelector<HTMLInputElement>('#shortcuts')!;
const list = document.querySelector<HTMLUListElement>('#suggestions')!;

/** The commands that can be suggested, where the last of those with the same name counts. */
function suggestible(commands: [string, string][]) {
  return [...new Map(commands)]
    .filter(([latex, char]) => /^\\[A-Za-z]/.test(latex) && char !== '')
    .sort(([a], [b]) => a.localeCompare(b, 'en', { sensitivity: 'base' }) || a.length - b.length);
}


const standardCommands: [string, string][] = [
  ...combiningmarks.map(([latex, char]): [string, string] => [`${latex}{}`, `◌${char}`]),
  ...replacements,
  ...operators,
  ['\\ce{}', 'H₂O'],
  ['\\frac{}{}', 'a/b'],
  ['\\sqrt{}', '√'],
];
const shortcutCommands: [string, string][] = [
  ...templates.map(([latex, text]): [string, string] => [
    `${latex}${'{}'.repeat(Math.max(...text.match(/#\d/g)!.map(argument => Number(argument[1]))))}`,
    text.replace(/#\d/g, '◌'),
  ]),
  ...derivatives.map(([latex, sign]): [string, string] => [`${latex}{}{}`, `${sign}/${sign}`]),
  ...shortcuts,
  ...shortcutOperators,
];
const suggestions = suggestible(standardCommands);
const suggestionsAndShortcuts = suggestible([...standardCommands, ...shortcutCommands]);

const NO_SHORTCUTS = '#no-shortcuts';  // in the address of the page

let selected = -1;


function convert() {
  const shortcuts = shortcutsToggle.checked;
  unicodeOutput.value = replace(latexInput.value, { shortcuts });
  permalink.href = `?${encodeURIComponent(latexInput.value)}${shortcuts ? '' : NO_SHORTCUTS}`;
  copyButton.disabled = unicodeOutput.value === '';
}


/** Where the command in front of the cursor starts and what has been typed of it. */
function typedCommand() {
  const cursor = latexInput.selectionStart ?? latexInput.value.length;
  const match = /\\[^\\\s]*$/.exec(latexInput.value.slice(0, cursor));
  return match && { start: match.index, cursor, text: match[0] };
}


function hideSuggestions() {
  list.hidden = true;
  latexInput.ariaExpanded = 'false';
  latexInput.removeAttribute('aria-activedescendant');
}


function select(index: number) {
  const options = [...list.children];
  selected = (index + options.length) % options.length;
  options.forEach((option, i) => {
    option.ariaSelected = String(i === selected);
  });
  options[selected].scrollIntoView({ block: 'nearest' });
  latexInput.setAttribute('aria-activedescendant', options[selected].id);
}


function accept(latex: string) {
  const typed = typedCommand();
  if (typed) {
    latexInput.setRangeText(latex, typed.start, typed.cursor, 'end');
    if (latex.endsWith('{}')) {  // put the cursor between the braces
      const cursor = typed.start + latex.indexOf('{}') + 1;
      latexInput.setSelectionRange(cursor, cursor);
    }
  }
  latexInput.focus();
  hideSuggestions();
  convert();
}


function suggest() {
  const typed = typedCommand();
  const commands = shortcutsToggle.checked ? suggestionsAndShortcuts : suggestions;
  const matches = typed ? commands.filter(([latex]) => latex.startsWith(typed.text)).slice(0, MAX_SUGGESTIONS) : [];
  if (matches.length === 0 || (matches.length === 1 && matches[0][0] === typed?.text)) {
    hideSuggestions();
    return;
  }

  list.replaceChildren(...matches.map(([latex, char], i) => {
    const option = document.createElement('li');
    option.id = `suggestion${i}`;
    option.role = 'option';
    option.dataset.latex = latex;
    const symbol = document.createElement('span');
    symbol.textContent = char;
    option.append(symbol, latex);
    return option;
  }));
  list.hidden = false;
  latexInput.ariaExpanded = 'true';
  latexInput.removeAttribute('aria-activedescendant');
  selected = -1;
}


latexInput.addEventListener('input', () => {
  convert();
  suggest();
});

latexInput.addEventListener('keydown', event => {
  if (list.hidden) return;
  if (event.key === 'ArrowDown') select(selected + 1);
  else if (event.key === 'ArrowUp') select(selected < 0 ? -1 : selected - 1);
  else if (event.key === 'Escape') hideSuggestions();
  else if (event.key === 'Enter' && selected >= 0) {
    accept((list.children[selected] as HTMLElement).dataset.latex!);
  } else return;
  event.preventDefault();
});

latexInput.addEventListener('blur', hideSuggestions);

// before the input loses the focus
list.addEventListener('mousedown', event => {
  event.preventDefault();
  const option = (event.target as Element).closest<HTMLElement>('li');
  if (option) accept(option.dataset.latex!);
});

shortcutsToggle.addEventListener('change', convert);

document.querySelector('form')!.addEventListener('submit', event => event.preventDefault());

unicodeOutput.addEventListener('focus', () => unicodeOutput.select());

copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(unicodeOutput.value);
    copyButton.textContent = 'Copied';
    setTimeout(() => {
      copyButton.textContent = 'Copy';
    }, 1500);
  } catch {
    unicodeOutput.focus();  // no clipboard access: leave the text selected
  }
});

function element(tag: string, text: string) {
  const created = document.createElement(tag);
  created.textContent = text;
  return created;
}


document.querySelector('#shortcutList')!.append(...shortcutGroups.flatMap(([title, rows]) => {
  const list = document.createElement('dl');
  const length = Math.max(...rows.map(([latex]) => latex.join(' ').length));
  if (length < 10) list.className = 'short';
  if (length > 30) list.className = 'long';
  list.append(...rows.map(([latex, unicode]) => {
    const row = document.createElement('div');
    row.append(...latex.map(name => element('dt', name)), element('dd', unicode));
    return row;
  }));
  return [element('h2', title), list];
}));

shortcutsToggle.checked = location.hash !== NO_SHORTCUTS;

if (location.search) {
  try {
    latexInput.value = decodeURIComponent(location.search.slice(1));
  } catch {
    // not a permalink: a malformed escape like `?%` must not stop the page from loading
  }
  convert();
}
