// Static SVG icons (never built from user data, so innerHTML is safe).
const svg = (body, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  sidebar: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M6 3v10"/>'),
  menu: svg('<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>'),
  panel: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M2 9.5h12"/>'),
  play: svg('<path d="M5 3.2v9.6a.5.5 0 0 0 .77.42l7.4-4.8a.5.5 0 0 0 0-.84l-7.4-4.8A.5.5 0 0 0 5 3.2z" fill="currentColor" stroke="none"/>', 14),
  stop: svg('<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none"/>', 14),
  folder: svg('<path d="M1.75 4.25c0-.55.45-1 1-1h3.1l1.5 1.5h5.9c.55 0 1 .45 1 1v6.5c0 .55-.45 1-1 1H2.75c-.55 0-1-.45-1-1z"/>'),
  file: svg('<path d="M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1z"/><path d="M9 1.75V5h3.25"/>'),
  files: svg('<path d="M5.5 1.75h4.25l3 3v6.5c0 .55-.45 1-1 1H5.5c-.55 0-1-.45-1-1v-8.5c0-.55.45-1 1-1z"/><path d="M9.75 1.75v3h3"/><path d="M2.5 4.5v8.75c0 .55.45 1 1 1H10"/>', 22),
  search: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5l3.5 3.5"/>'),
  searchLg: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5l3.5 3.5"/>', 22),
  box: svg('<path d="M8 1.75l5.5 3v6.5L8 14.25l-5.5-3v-6.5z"/><path d="M2.5 4.75L8 7.75l5.5-3M8 7.75v6.5"/>', 22),
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
  chevron: svg('<path d="M6 4l4 4-4 4"/>', 12),
  chevronDown: svg('<path d="M4 6l4 4 4-4"/>', 12),
  plus: svg('<path d="M8 3v10M3 8h10"/>'),
  filePlus: svg('<path d="M4 1.75h5l3.25 3.25v8.25c0 .55-.45 1-1 1H4c-.55 0-1-.45-1-1V2.75c0-.55.45-1 1-1z"/><path d="M7.6 7.5v4M5.6 9.5h4"/>'),
  folderPlus: svg('<path d="M1.75 4.25c0-.55.45-1 1-1h3.1l1.5 1.5h5.9c.55 0 1 .45 1 1v6.5c0 .55-.45 1-1 1H2.75c-.55 0-1-.45-1-1z"/><path d="M8 7v4M6 9h4"/>'),
  refresh: svg('<path d="M13.25 3.5v3h-3"/><path d="M13 6.5A5.25 5.25 0 1 0 13.25 9.5"/>'),
  collapse: svg('<path d="M4.5 10.5L8 7l3.5 3.5M4.5 6.5L8 3l3.5 3.5" transform="translate(0 2)"/>'),
  x: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 14),
  clear: svg('<circle cx="8" cy="8" r="5.75"/><path d="M4 12L12 4"/>'),
  terminal: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M4.5 6l2 2-2 2M8 10.5h3.5"/>'),
};

/** Fill every `[data-icon]` placeholder under `root`. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const markup = ICONS[el.dataset.icon];
    if (markup) el.innerHTML = markup;
  }
}
