// CodeMirror 6 manager: one EditorView, one cached EditorState per open file, so
// switching tabs keeps cursor/selection/undo history and costs a setState (<2ms).
import { EditorState, EditorSelection, Compartment, RangeSetBuilder } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLine,
  highlightWhitespace,
  Decoration,
  ViewPlugin,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  indentMore,
  undo,
  redo,
  cursorCharLeft,
  cursorCharRight,
  cursorLineUp,
  cursorLineDown,
  indentLess,
  toggleComment,
  copyLineDown,
  deleteLine,
} from '@codemirror/commands';
import {
  acceptCompletion,
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completeFromList,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { gotoLine, highlightSelectionMatches, openSearchPanel, searchKeymap } from '@codemirror/search';
import { lintKeymap } from '@codemirror/lint';
import {
  HighlightStyle,
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { cleanPaste } from './paste.js';

const languageConf = new Compartment();
const indentConf = new Compartment();
const wrapConf = new Compartment();
const gutterConf = new Compartment();
const activeLineConf = new Compartment();
const bracketsConf = new Compartment();
const completionConf = new Compartment();
const whitespaceConf = new Compartment();

/** Grammars are imported on first use only (startup stays plain text). */
const LANGUAGES = {
  py: { label: 'Python', load: () => import('@codemirror/lang-python').then((m) => m.python()) },
  java: { label: 'Java', load: () => import('@codemirror/lang-java').then((m) => [m.java(), m.javaLanguage.data.of({ autocomplete: completeFromList(JAVA_WORDS) })]) },
  json: { label: 'JSON', load: () => import('@codemirror/lang-json').then((m) => m.json()) },
  md: { label: 'Markdown', load: () => import('@codemirror/lang-markdown').then((m) => m.markdown()) },
  js: { label: 'JavaScript', load: () => import('@codemirror/lang-javascript').then((m) => m.javascript()) },
  mjs: { label: 'JavaScript', load: () => import('@codemirror/lang-javascript').then((m) => m.javascript()) },
  cjs: { label: 'JavaScript', load: () => import('@codemirror/lang-javascript').then((m) => m.javascript()) },
  jsx: { label: 'JavaScript JSX', load: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true })) },
  ts: { label: 'TypeScript', load: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ typescript: true })) },
  tsx: {
    label: 'TypeScript JSX',
    load: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true, typescript: true })),
  },
  html: { label: 'HTML', load: () => import('@codemirror/lang-html').then((m) => m.html()) },
  htm: { label: 'HTML', load: () => import('@codemirror/lang-html').then((m) => m.html()) },
  css: { label: 'CSS', load: () => import('@codemirror/lang-css').then((m) => m.css()) },
};
const languageCache = new Map();

const theme = EditorView.theme({
  '&': { backgroundColor: 'var(--bg-editor)', color: 'var(--text-primary)' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '6px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--selection) !important',
  },
  '.cm-gutters': { backgroundColor: 'var(--bg-editor)', color: 'var(--text-muted)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 16px', minWidth: '40px' },
  '.cm-foldGutter .cm-gutterElement': { color: 'var(--text-muted)', padding: '0 4px' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-primary)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'transparent',
    outline: '1px solid var(--text-muted)',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--search-match)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection)' },
  '.cm-panels': { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border-subtle)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-subtle)',
    borderRadius: '6px',
    boxShadow: 'var(--shadow-pop)',
    overflow: 'hidden',
  },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', padding: '4px' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px', borderRadius: '4px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--bg-selected)', color: 'var(--text-primary)' },
  '.cm-completionIcon': { opacity: '0.7' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--bg-active)', border: 'none', color: 'var(--text-secondary)' },
});

const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: 'var(--syn-keyword)' },
    { tag: [t.controlKeyword], color: 'var(--syn-control)' },
    { tag: [t.string, t.special(t.string), t.character, t.docString], color: 'var(--syn-string)' },
    { tag: [t.regexp, t.escape], color: 'var(--syn-operator)' },
    { tag: [t.number, t.integer, t.float], color: 'var(--syn-number)' },
    { tag: [t.bool, t.null, t.atom, t.constant(t.variableName), t.standard(t.variableName)], color: 'var(--syn-constant)' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
    {
      tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.macroName],
      color: 'var(--syn-function)',
    },
    { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: 'var(--syn-type)' },
    { tag: [t.annotation, t.meta, t.processingInstruction], color: 'var(--syn-property)' },
    { tag: [t.operator, t.derefOperator, t.arithmeticOperator, t.logicOperator, t.compareOperator], color: 'var(--syn-operator)' },
    { tag: [t.punctuation, t.bracket, t.separator, t.angleBracket], color: 'var(--text-secondary)' },
    { tag: [t.variableName, t.definition(t.variableName)], color: 'var(--syn-variable)' },
    { tag: [t.self, t.special(t.variableName)], color: 'var(--syn-tag)', fontStyle: 'italic' },
    { tag: [t.propertyName, t.definition(t.propertyName)], color: 'var(--syn-property)' },
    { tag: [t.attributeName], color: 'var(--syn-number)' },
    { tag: [t.tagName], color: 'var(--syn-tag)' },
    { tag: [t.heading], color: 'var(--syn-function)', fontWeight: '700' },
    { tag: [t.link, t.url], color: 'var(--syn-type)', textDecoration: 'underline' },
    { tag: [t.quote], color: 'var(--syn-comment)', fontStyle: 'italic' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: t.invalid, color: 'var(--syn-invalid)' },
  ]),
);

/** Word completion from the open document for every language (cheap, local). */
const wordCompletion = EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]);

/** The Java grammar ships no completion source: keywords, common types and snippets. */
const JAVA_WORDS = [
  ...'abstract boolean break byte case catch char class continue default do double else enum extends final finally float for if implements import instanceof int interface long new package private protected public return short static super switch this throw throws try void while var record null true false'
    .split(' ')
    .map((label) => ({ label, type: 'keyword' })),
  ...'String Integer Double Boolean Character Math System Scanner List ArrayList Map HashMap Set HashSet Arrays Collections Optional Random Object Exception StringBuilder'
    .split(' ')
    .map((label) => ({ label, type: 'class' })),
  snippetCompletion('public static void main(String[] args) {\n\t${}\n}', { label: 'main', detail: 'main method', type: 'snippet' }),
  snippetCompletion('System.out.println(${});', { label: 'sout', detail: 'System.out.println', type: 'snippet' }),
  snippetCompletion('for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}', { label: 'fori', detail: 'for loop', type: 'snippet' }),
  snippetCompletion('Scanner ${sc} = new Scanner(System.in);', { label: 'scanner', detail: 'read input', type: 'snippet' }),
];

const CODE_EXTS = new Set(['py', 'java', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'json', 'css', 'html', 'htm']);

/**
 * Insert clipboard text after cleaning it (see paste.js). Used by the paste event and
 * the touch "Tempel" key. Multi-cursor pastes keep CodeMirror's own splitting.
 * @returns {boolean} false when the default paste should run
 */
function insertPasted(v, raw) {
  if (v.state.selection.ranges.length > 1) return false;
  const code = CODE_EXTS.has(docs.get(activePath)?.ext ?? '');
  v.dispatch(
    v.state.changeByRange((range) => {
      const line = v.state.doc.lineAt(range.from);
      const atLineStart = !v.state.doc.sliceString(line.from, range.from).trim();
      const text = cleanPaste(raw, { atLineStart, code });
      return { changes: { from: range.from, to: range.to, insert: text }, range: EditorSelection.cursor(range.from + text.length) };
    }),
    { scrollIntoView: true, userEvent: 'input.paste' },
  );
  return true;
}

const pasteCleaner = EditorView.domEventHandlers({
  paste(event, v) {
    const raw = event.clipboardData?.getData('text/plain');
    if (!raw || !insertPasted(v, raw)) return false;
    event.preventDefault();
    return true;
  },
});

/** Touch "Tempel" key: some Android keyboards never deliver a paste event. */
export async function pasteFromClipboard() {
  if (!view || !activePath) return false;
  const raw = await navigator.clipboard.readText();
  if (!raw) return false;
  view.focus();
  return insertPasted(view, raw);
}

/**
 * @typedef {{state: EditorState, savedDoc: import('@codemirror/state').Text, lineEnding: 'lf'|'crlf',
 *            ext: string, dirty: boolean, scroll: any, settingsVersion: number}} Doc
 */
/** @type {Map<string, Doc>} */
const docs = new Map();
/** @type {EditorView} */
let view;
let activePath = null;
let settings = {
  tabSize: 4,
  useSpaces: true,
  wordWrap: false,
  lineNumbers: true,
  highlightActiveLine: true,
  autoCloseBrackets: true,
  autocomplete: true,
  renderWhitespace: false,
};
let settingsVersion = 0;
let cursorFrame = 0;
const hooks = { onDirty: (_path, _dirty) => {}, onCursor: (_info) => {}, onChange: (_path) => {} };

const extOf = (path) => {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

function indentExtensions() {
  const unit = settings.useSpaces ? ' '.repeat(settings.tabSize) : '\t';
  return [indentUnit.of(unit), EditorState.tabSize.of(settings.tabSize)];
}

/** Every user-toggleable piece of the setup, keyed by compartment. */
function configurable() {
  return [
    [indentConf, indentExtensions()],
    [wrapConf, settings.wordWrap ? EditorView.lineWrapping : []],
    [gutterConf, settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []],
    [activeLineConf, settings.highlightActiveLine ? highlightActiveLine() : []],
    [bracketsConf, settings.autoCloseBrackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []],
    [completionConf, settings.autocomplete ? [autocompletion(), keymap.of(completionKeymap)] : []],
    [whitespaceConf, settings.renderWhitespace ? highlightWhitespace() : []],
  ];
}

function reconfigureEffects() {
  return configurable().map(([conf, ext]) => conf.reconfigure(ext));
}

function reportCursor() {
  if (cursorFrame) return;
  // Throttle to one status bar update per frame while typing/dragging selections.
  cursorFrame = requestAnimationFrame(() => {
    cursorFrame = 0;
    if (!view || !activePath) return;
    const { state } = view;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const doc = docs.get(activePath);
    hooks.onCursor({
      line: line.number,
      col: head - line.from + 1,
      selected: state.selection.ranges.reduce((n, r) => n + r.to - r.from, 0),
      language: LANGUAGES[doc?.ext]?.label ?? 'Plain Text',
      lineEnding: doc?.lineEnding ?? 'lf',
      indent: settings.useSpaces ? `Spasi: ${settings.tabSize}` : `Tab: ${settings.tabSize}`,
    });
  });
}

const updateListener = EditorView.updateListener.of((update) => {
  if (update.docChanged && activePath) {
    const doc = docs.get(activePath);
    if (doc) {
      // Length check first: full comparison only when lengths match (rare while typing).
      const dirty = update.state.doc.length !== doc.savedDoc.length || !update.state.doc.eq(doc.savedDoc);
      if (dirty !== doc.dirty) {
        doc.dirty = dirty;
        hooks.onDirty(activePath, dirty);
      }
    }
    hooks.onChange(activePath);
  }
  if (update.docChanged || update.selectionSet) reportCursor();
});

// Indent guides (Python blocks are indentation): the leading whitespace of each
// visible line gets one mark; CSS paints a 1px line at every indent stop.
const indentMark = Decoration.mark({ class: 'cm-indent' });

function indentDecorations(view) {
  const builder = new RangeSetBuilder();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const lead = /^[ \t]+/.exec(line.text);
      if (lead && lead[0].length < line.length) builder.add(line.from, line.from + lead[0].length, indentMark);
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

const indentGuides = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = indentDecorations(view);
    }

    update(update) {
      if (update.docChanged || update.viewportChanged) this.decorations = indentDecorations(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function createState(content) {
  return EditorState.create({
    doc: content,
    extensions: [
      // The pieces of codemirror's basicSetup that are always on; the rest is configurable().
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentGuides,
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      highlightSelectionMatches(),
      keymap.of([
        // Tab finishes the suggested word ("pri" → print); it only indents when none is open.
        { key: 'Tab', run: acceptCompletion },
        indentWithTab,
        { key: 'Ctrl-g', run: gotoLine, preventDefault: true },
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...lintKeymap,
      ]),
      wordCompletion,
      pasteCleaner,
      languageConf.of([]),
      ...configurable().map(([conf, ext]) => conf.of(ext)),
      theme,
      highlight,
      updateListener,
    ],
  });
}

async function attachLanguage(path) {
  const ext = docs.get(path)?.ext;
  const lang = LANGUAGES[ext];
  if (!lang) return;
  try {
    if (!languageCache.has(ext)) languageCache.set(ext, await lang.load());
  } catch (err) {
    console.error(`[editor] failed to load ${ext} grammar`, err);
    return;
  }
  const doc = docs.get(path);
  if (!doc) return;
  const effects = languageConf.reconfigure(languageCache.get(ext));
  if (path === activePath) view.dispatch({ effects });
  else doc.state = doc.state.update({ effects }).state;
}

// ---------- Public API ----------

/** @param {HTMLElement} host @param {{onDirty: Function, onCursor: Function}} callbacks */
export function initEditor(host, callbacks) {
  Object.assign(hooks, callbacks);
  view = new EditorView({ state: createState(''), parent: host });
}

/** Register a document (no-op if already open). */
export function openDocument(path, content, lineEnding = 'lf') {
  if (docs.has(path)) return;
  const state = createState(content);
  docs.set(path, { state, savedDoc: state.doc, lineEnding, ext: extOf(path), dirty: false, scroll: null, settingsVersion });
  attachLanguage(path);
}

/** Swap the visible document; `null` shows an empty, inert editor. */
export function activate(path) {
  if (path === activePath) return;
  const current = activePath && docs.get(activePath);
  if (current) {
    current.state = view.state;
    current.scroll = view.scrollSnapshot();
  }
  activePath = path;
  const next = path && docs.get(path);
  if (!next) {
    view.setState(createState(''));
    return;
  }
  view.setState(next.state);
  if (next.settingsVersion !== settingsVersion) {
    view.dispatch({ effects: reconfigureEffects() });
    next.settingsVersion = settingsVersion;
  }
  if (next.scroll) view.dispatch({ effects: next.scroll });
  reportCursor();
}

export function closeDocument(path) {
  docs.delete(path);
  if (path === activePath) activePath = null;
}

export function hasDocument(path) {
  return docs.has(path);
}

export function isDirty(path) {
  return docs.get(path)?.dirty ?? false;
}

function stateOf(path) {
  return path === activePath ? view.state : docs.get(path)?.state;
}

/** Content with the file's original line endings restored. */
export function getContent(path) {
  const state = stateOf(path);
  const doc = docs.get(path);
  if (!state || !doc) return '';
  return state.doc.sliceString(0, state.doc.length, doc.lineEnding === 'crlf' ? '\r\n' : '\n');
}

/** Text as last saved/loaded (LF endings), for the hot-exit "disk unchanged" check. */
export function getSavedContent(path) {
  return docs.get(path)?.savedDoc.sliceString(0) ?? '';
}

/** Replace the ACTIVE document's text as an unsaved edit (hot-exit restore). */
export function replaceContent(path, text) {
  if (!view || path !== activePath) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text.replace(/\r\n/g, '\n') } });
}

export function markSaved(path) {
  const doc = docs.get(path);
  const state = stateOf(path);
  if (!doc || !state) return;
  doc.savedDoc = state.doc;
  if (doc.dirty) {
    doc.dirty = false;
    hooks.onDirty(path, false);
  }
}

/** Move a document to a new key (file renamed / untitled saved as). */
export function renameDocument(oldPath, newPath) {
  const doc = docs.get(oldPath);
  if (!doc) return;
  docs.delete(oldPath);
  if (oldPath === activePath) doc.state = view.state;
  const oldExt = doc.ext;
  doc.ext = extOf(newPath);
  docs.set(newPath, doc);
  if (oldPath === activePath) activePath = newPath;
  if (doc.ext !== oldExt) {
    const effects = languageConf.reconfigure([]);
    if (newPath === activePath) view.dispatch({ effects });
    else doc.state = doc.state.update({ effects }).state;
    attachLanguage(newPath);
  }
}

/** Jump to 1-based line/column (column in UTF-16 units, as search.rs reports). */
export function gotoPosition(line, col = 1, { focus = true } = {}) {
  if (!view || !activePath) return;
  const doc = view.state.doc;
  const ln = doc.line(Math.min(Math.max(1, line), doc.lines));
  const pos = Math.min(ln.from + Math.max(0, col - 1), ln.to);
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  if (focus) view.focus();
}

const KEY_COMMANDS = { tab: (v) => acceptCompletion(v) || indentMore(v), undo, redo, left: cursorCharLeft, right: cursorCharRight, up: cursorLineUp, down: cursorLineDown, outdent: indentLess, comment: toggleComment, find: openSearchPanel, duplicate: copyLineDown, deleteLine };

/**
 * Insert text at every cursor (touch symbol bar). `caretBack` moves the caret
 * left afterwards, so "()" lands with the caret between the brackets.
 */
export function insertAtCursor(text, caretBack = 0) {
  if (!view || !activePath) return;
  view.dispatch(view.state.replaceSelection(text));
  for (let i = 0; i < caretBack; i++) cursorCharLeft(view);
  view.focus();
}

/** Run a named editing command from the touch symbol bar. */
export function runEditorCommand(name) {
  if (!view || !activePath || !KEY_COMMANDS[name]) return;
  KEY_COMMANDS[name](view);
  view.focus();
}

/**
 * Syntax errors the parser found (error nodes in the Lezer tree), 1-based.
 * Grammars recover from errors, so this is cheap and works for every language.
 * @returns {{line: number, col: number, message: string}[]}
 */
export function syntaxErrors(path, limit = 50) {
  const state = stateOf(path);
  const doc = docs.get(path);
  if (!state || !doc || !LANGUAGES[doc.ext]) return [];
  const out = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (out.length >= limit) return false;
      if (!node.type.isError) return undefined;
      const line = state.doc.lineAt(node.from);
      const near = state.doc.sliceString(node.from, Math.min(node.to, node.from + 20)).trim();
      out.push({
        line: line.number,
        col: node.from - line.from + 1,
        message: near ? `Sintaks tidak valid di dekat "${near}"` : 'Sintaks tidak lengkap (kurang tanda tutup?)',
      });
      return false;
    },
  });
  return out;
}

/** Replace a document's text with what is on disk (Revert File); keeps it undoable. */
export function reloadDocument(path, content, lineEnding = 'lf') {
  const doc = docs.get(path);
  if (!doc) return;
  const text = content.replace(/\r\n/g, '\n');
  if (path === activePath) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  } else {
    doc.state = doc.state.update({ changes: { from: 0, to: doc.state.doc.length, insert: text } }).state;
  }
  doc.lineEnding = lineEnding;
  markSaved(path);
}

/** Manual-save clean-ups (never on auto save: trimming while typing moves the caret). */
export function prepareForSave(path, { trimTrailingWhitespace = false, insertFinalNewline = false } = {}) {
  const state = stateOf(path);
  if (!state || (!trimTrailingWhitespace && !insertFinalNewline)) return;
  const changes = [];
  if (trimTrailingWhitespace) {
    for (let i = 1; i <= state.doc.lines; i++) {
      const line = state.doc.line(i);
      const m = /[ \t]+$/.exec(line.text);
      if (m) changes.push({ from: line.to - m[0].length, to: line.to });
    }
  }
  if (insertFinalNewline && state.doc.length > 0 && !state.doc.sliceString(state.doc.length - 1).endsWith('\n')) {
    changes.push({ from: state.doc.length, insert: '\n' });
  }
  if (!changes.length) return;
  if (path === activePath) view.dispatch({ changes });
  else docs.get(path).state = state.update({ changes }).state;
}

/** Open CodeMirror's "go to line" panel (status bar click / Ctrl+G). */
export function promptGotoLine() {
  if (view && activePath) gotoLine(view);
}

export function focusEditor() {
  if (activePath) view?.focus();
}

export function languageLabel(path) {
  return LANGUAGES[extOf(path)]?.label ?? 'Plain Text';
}

/** @param {{tabSize: number, useSpaces: boolean, wordWrap: boolean, editorFontSize: number}} next */
const FONT_STACKS = {
  default: '"JetBrains Mono", "SF Mono", "Cascadia Code", Menlo, Consolas, monospace',
  jetbrains: '"JetBrains Mono", Menlo, Consolas, monospace',
  fira: '"Fira Code", "Fira Mono", Menlo, Consolas, monospace',
  sf: '"SF Mono", Menlo, monospace',
  cascadia: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
  consolas: 'Consolas, "Courier New", monospace',
};

export function applyEditorSettings(next) {
  settings = {
    tabSize: next.tabSize,
    useSpaces: next.useSpaces,
    wordWrap: next.wordWrap,
    lineNumbers: next.lineNumbers ?? true,
    highlightActiveLine: next.highlightActiveLine ?? true,
    autoCloseBrackets: next.autoCloseBrackets ?? true,
    autocomplete: next.autocomplete ?? true,
    renderWhitespace: next.renderWhitespace ?? false,
  };
  const root = document.documentElement.style;
  root.setProperty('--editor-font-size', `${next.editorFontSize}px`);
  root.setProperty('--editor-line-height', String((next.editorLineHeight ?? 16) / 10));
  root.setProperty('--font-editor', FONT_STACKS[next.editorFontFamily] ?? FONT_STACKS.default);
  root.setProperty('--editor-tab-size', String(next.tabSize));
  settingsVersion++;
  if (!view) return;
  // Only the visible doc is reconfigured now; cached ones catch up on activation.
  view.dispatch({ effects: reconfigureEffects() });
  const doc = activePath && docs.get(activePath);
  if (doc) doc.settingsVersion = settingsVersion;
  reportCursor();
}
