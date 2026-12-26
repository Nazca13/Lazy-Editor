// File-type icons for the explorer, tabs and Quick Open. Every SVG is a static
// string chosen from a fixed map by key, never built from the file name, so
// innerHTML stays safe.
const wrap = (body) => `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${body}</svg>`;
const badge = (bg, ink, text, size = 6.5) =>
  wrap(
    `<rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="${bg}"/>` +
      `<text x="8" y="10.9" text-anchor="middle" font-family="-apple-system,'Segoe UI',sans-serif" font-size="${size}" font-weight="700" fill="${ink}">${text}</text>`,
  );
const glyph = (color, text, size = 9) =>
  wrap(
    `<text x="8" y="12" text-anchor="middle" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="${size}" font-weight="700" fill="${color}">${text}</text>`,
  );

const SVG = {
  python: wrap(
    '<path fill="#3776AB" d="M7.9 1.2c-3.1 0-2.9 1.35-2.9 1.35v1.4h3v.42H3.8S1.8 4.15 1.8 7.4s1.75 3.13 1.75 3.13h1.05V9s-.06-1.75 1.72-1.75h2.96s1.67.03 1.67-1.62V2.9S11.2 1.2 7.9 1.2zM6.25 2.15a.54.54 0 1 1 0 1.08.54.54 0 0 1 0-1.08z"/>' +
      '<path fill="#FFD43B" d="M8.1 14.8c3.1 0 2.9-1.35 2.9-1.35v-1.4H8v-.42h4.2s2 .22 2-3.03-1.75-3.13-1.75-3.13H11.4V7s.06 1.75-1.72 1.75H6.72S5.05 8.72 5.05 10.37v2.73S4.8 14.8 8.1 14.8zm1.65-.95a.54.54 0 1 1 0-1.08.54.54 0 0 1 0 1.08z"/>',
  ),
  java: wrap(
    '<path fill="none" stroke="#5382A1" stroke-width="1.1" stroke-linecap="round" d="M6.2 1.5c-1 1 1 1.6 0 2.8M8.6 1.2c-1.2 1.2 1.2 1.9 0 3.3"/>' +
      '<path fill="#E76F00" d="M2.8 6.2h8.4v3.6a3.6 3.6 0 0 1-3.6 3.6h-1.2a3.6 3.6 0 0 1-3.6-3.6z"/>' +
      '<path fill="none" stroke="#E76F00" stroke-width="1.2" d="M11.2 7.1h.9a1.5 1.5 0 0 1 0 3h-1.1"/>' +
      '<path fill="#5382A1" d="M2.2 14h9.6v.9H2.2z"/>',
  ),
  javascript: badge('#F7DF1E', '#222222', 'JS'),
  typescript: badge('#3178C6', '#FFFFFF', 'TS'),
  json: glyph('#CBCB41', '{}', 9.5),
  markdown: wrap(
    '<rect x="1" y="3.5" width="14" height="9" rx="1.8" fill="none" stroke="#519ABA" stroke-width="1.2"/>' +
      '<path fill="none" stroke="#519ABA" stroke-width="1.3" stroke-linejoin="round" d="M3.6 10.3V5.8l1.7 2 1.7-2v4.5"/>' +
      '<path fill="none" stroke="#519ABA" stroke-width="1.3" stroke-linejoin="round" d="M11 5.8v4.2m-1.6-1.6L11 10l1.6-1.6"/>',
  ),
  html: glyph('#E44D26', '&lt;/&gt;', 7.5),
  css: glyph('#42A5F5', '#', 11),
  c: badge('#5C6BC0', '#FFFFFF', 'C', 8),
  cpp: badge('#5C6BC0', '#FFFFFF', 'C++', 5.5),
  go: badge('#00ADD8', '#FFFFFF', 'GO', 6.5),
  rust: badge('#DEA584', '#2B1B10', 'RS', 6.5),
  swift: badge('#F05138', '#FFFFFF', 'SW', 6),
  shell: glyph('#4CC38A', '&gt;_', 8),
  git: wrap(
    '<path fill="#F05033" d="M14.7 7.3L8.7 1.3a1 1 0 0 0-1.4 0L6 2.6l1.6 1.6a1.2 1.2 0 0 1 1.5 1.5l1.6 1.6a1.2 1.2 0 1 1-.7.7L8.5 6.5v4a1.2 1.2 0 1 1-1-.04V6.4a1.2 1.2 0 0 1-.65-1.57L5.3 3.3 1.3 7.3a1 1 0 0 0 0 1.4l6 6a1 1 0 0 0 1.4 0l6-6a1 1 0 0 0 0-1.4z"/>',
  ),
  image: wrap(
    '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" fill="none" stroke="#A074C4" stroke-width="1.2"/>' +
      '<circle cx="5.5" cy="6.2" r="1.2" fill="#A074C4"/><path fill="#A074C4" d="M2.5 12.5l3.6-3.8 2.2 2.2 2.2-2.6 3 4.2z"/>',
  ),
  config: wrap(
    '<circle cx="8" cy="8" r="2.2" fill="none" stroke="#8E96A3" stroke-width="1.3"/>' +
      '<path fill="none" stroke="#8E96A3" stroke-width="1.3" stroke-linecap="round" d="M8 1.8v1.8M8 12.4v1.8M14.2 8h-1.8M3.6 8H1.8M12.4 3.6l-1.3 1.3M4.9 11.1l-1.3 1.3M12.4 12.4l-1.3-1.3M4.9 4.9L3.6 3.6"/>',
  ),
  text: wrap(
    '<path fill="none" stroke="#8E96A3" stroke-width="1.2" stroke-linejoin="round" d="M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1z"/>' +
      '<path fill="none" stroke="#8E96A3" stroke-width="1.2" stroke-linecap="round" d="M5.5 8h5M5.5 10.5h5"/>',
  ),
  file: wrap(
    '<path fill="none" stroke="#8E96A3" stroke-width="1.2" stroke-linejoin="round" d="M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1z"/><path fill="none" stroke="#8E96A3" stroke-width="1.2" d="M9 1.75V5h3.25"/>',
  ),
  folder: wrap(
    '<path fill="#7A9CC6" d="M1.5 4c0-.6.45-1 1-1h3.4l1.5 1.5h6.1c.55 0 1 .45 1 1V12c0 .55-.45 1-1 1h-11c-.55 0-1-.45-1-1z"/>',
  ),
  folderOpen: wrap(
    '<path fill="#5F7FA8" d="M1.5 4c0-.6.45-1 1-1h3.4l1.5 1.5h5.1c.55 0 1 .45 1 1v1H4.2c-.45 0-.85.3-.97.73L1.5 12.2z"/>' +
      '<path fill="#7A9CC6" d="M3.3 7.6c.12-.4.5-.6.92-.6h10.3c.35 0 .6.33.5.66l-1.5 4.7c-.13.4-.5.64-.92.64H1.7z"/>',
  ),
};

const BY_EXT = {
  py: 'python', pyw: 'python', pyi: 'python',
  java: 'java', class: 'java', jar: 'java',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', jsonc: 'json',
  md: 'markdown', markdown: 'markdown',
  html: 'html', htm: 'html', xml: 'html', svg: 'image',
  css: 'css', scss: 'css', less: 'css',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp',
  go: 'go', rs: 'rust', swift: 'swift',
  sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'shell', bat: 'shell', cmd: 'shell',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', ico: 'image', bmp: 'image',
  toml: 'config', yaml: 'config', yml: 'config', ini: 'config', cfg: 'config', conf: 'config', env: 'config', lock: 'config',
  txt: 'text', log: 'text', csv: 'text',
};
const BY_NAME = {
  '.gitignore': 'git', '.gitattributes': 'git', '.gitmodules': 'git',
  '.env': 'config', '.editorconfig': 'config', dockerfile: 'config', makefile: 'config',
};

/** Icon key for a file name (pure; exported for tests). */
export function fileIconKey(name) {
  const lower = name.toLowerCase();
  if (BY_NAME[lower]) return BY_NAME[lower];
  const dot = lower.lastIndexOf('.');
  return (dot >= 0 && BY_EXT[lower.slice(dot + 1)]) || 'file';
}

/** Static SVG markup for a tree row / tab / picker item. */
export function fileIconSvg(name, { isDir = false, open = false } = {}) {
  if (isDir) return open ? SVG.folderOpen : SVG.folder;
  return SVG[fileIconKey(name)];
}
