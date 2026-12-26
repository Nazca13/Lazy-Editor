// Command Palette (Cmd/Ctrl+Shift+P): every action reachable without the mouse.
import { openPicker } from './search-panel.js';

/** @type {{id: string, title: string, keys?: string, run: () => void}[]} */
const commands = [];

export function registerCommands(list) {
  commands.push(...list);
}

export function openCommandPalette() {
  openPicker({
    placeholder: 'Ketik perintah…',
    items: () => commands,
    label: (c) => c.title,
    hint: (c) => c.keys ?? '',
    onPick: (c) => c.run(),
    empty: 'Perintah tidak ditemukan.',
  });
}
