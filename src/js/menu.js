// In-app application menu (Windows/Linux/Android; macOS uses the native menu bar
// built in lib.rs with the same action ids). Keyboard: arrows, Enter, Escape.

let menuEl = null;
let restoreFocus = null;

export function closeAppMenu() {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  restoreFocus?.focus?.();
}

function onOutside(e) {
  if (menuEl && !menuEl.contains(e.target) && !e.target.closest('#app-menu-btn')) closeAppMenu();
}

function onKey(e) {
  if (!menuEl) return;
  const items = [...menuEl.querySelectorAll('.context-menu__item:not(:disabled)')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeAppMenu();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    next?.focus();
  }
}

/**
 * @param {HTMLElement} anchor button the menu drops down from
 * @param {({id: string, label: string, keys?: string, checked?: boolean, disabled?: boolean} | 'sep')[]} items
 * @param {(id: string) => void} onPick
 */
export function openAppMenu(anchor, items, onPick) {
  if (menuEl) {
    closeAppMenu();
    return;
  }
  restoreFocus = document.activeElement;
  menuEl = document.createElement('div');
  menuEl.className = 'context-menu app-menu';
  menuEl.setAttribute('role', 'menu');
  for (const item of items) {
    if (item === 'sep') {
      const sep = document.createElement('div');
      sep.className = 'context-menu__sep';
      menuEl.append(sep);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'context-menu__item app-menu__item';
    b.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
    if (item.checked !== undefined) b.setAttribute('aria-checked', String(item.checked));
    b.disabled = Boolean(item.disabled);
    b.dataset.id = item.id;
    const check = document.createElement('span');
    check.className = 'app-menu__check';
    check.textContent = item.checked ? '✓' : '';
    const label = document.createElement('span');
    label.className = 'app-menu__label';
    label.textContent = item.label;
    const keys = document.createElement('span');
    keys.className = 'app-menu__keys';
    keys.textContent = item.keys ?? '';
    b.append(check, label, keys);
    menuEl.append(b);
  }
  menuEl.addEventListener('click', (e) => {
    const b = e.target.closest('.app-menu__item');
    if (!b || b.disabled) return;
    closeAppMenu();
    onPick(b.dataset.id);
  });
  document.body.append(menuEl);
  const r = anchor.getBoundingClientRect();
  const left = Math.min(r.left, window.innerWidth - menuEl.offsetWidth - 8);
  const top = r.bottom + 4;
  menuEl.style.maxHeight = `${Math.max(120, window.innerHeight - top - 8)}px`;
  menuEl.style.transform = `translate3d(${Math.max(8, left)}px, ${top}px, 0)`;
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  menuEl.querySelector('.app-menu__item:not(:disabled)')?.focus();
}
