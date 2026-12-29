// Small floating menu shared by the file tree and the tab strip (looks like .context-menu).

let menuEl = null;

export function closeContextMenu() {
  menuEl?.remove();
  menuEl = null;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {(null | [string, () => void, ('danger')?] | [string, () => void, ('danger')?, boolean?])[]} items
 *   null = separator; [label, run, kind, disabled]
 */
export function openContextMenu(x, y, items) {
  closeContextMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'context-menu';
  menuEl.setAttribute('role', 'menu');
  for (const item of items) {
    if (!item) {
      const s = document.createElement('div');
      s.className = 'context-menu__sep';
      menuEl.append(s);
      continue;
    }
    const [label, run, kind, disabled] = item;
    const b = document.createElement('button');
    b.className = `context-menu__item${kind === 'danger' ? ' context-menu__item--danger' : ''}`;
    b.setAttribute('role', 'menuitem');
    b.textContent = label;
    b.disabled = Boolean(disabled);
    b.addEventListener('click', () => {
      closeContextMenu();
      run();
    });
    menuEl.append(b);
  }
  document.body.append(menuEl);
  const { width, height } = menuEl.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - height - 4));
  menuEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

document.addEventListener('pointerdown', (e) => {
  if (menuEl && !menuEl.contains(e.target)) closeContextMenu();
});
document.addEventListener('keydown', (e) => {
  if (menuEl && e.key === 'Escape') closeContextMenu();
});
window.addEventListener('blur', closeContextMenu);
