// Neo-Brutalist modal (solid scrim, zero blur) + promise-based confirm/prompt/choice.

let depth = 0;

/**
 * @param {{title?: string, className?: string, body: Node, footer?: Node, onClose?: () => void, header?: boolean}} opts
 * @returns {{close: () => void, dialog: HTMLElement}}
 */
export function openModal({ title, className = '', body, footer, onClose, header = true }) {
  const scrim = document.createElement('div');
  scrim.className = 'modal-scrim';
  scrim.style.zIndex = String(800 + depth++ * 2);
  const dialog = document.createElement('div');
  dialog.className = `modal-dialog ${className}`.trim();
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  if (header && title) {
    const head = document.createElement('div');
    head.className = 'modal__header';
    const h = document.createElement('h2');
    h.className = 'modal__title';
    h.textContent = title;
    head.append(h);
    dialog.append(head);
  }
  dialog.append(body);
  if (footer) dialog.append(footer);
  scrim.append(dialog);

  const previousFocus = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    depth--;
    document.removeEventListener('keydown', onKey, true);
    scrim.classList.remove('is-open');
    const remove = () => scrim.remove();
    scrim.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 300);
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
    onClose?.();
  };
  const onKey = (e) => {
    // Only the top-most modal reacts to Escape.
    if (e.key === 'Escape' && scrim.style.zIndex === String(800 + (depth - 1) * 2)) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  scrim.addEventListener('pointerdown', (e) => {
    if (e.target === scrim) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(scrim);
  requestAnimationFrame(() => {
    scrim.classList.add('is-open');
    const focusable =
      dialog.querySelector('[autofocus]') ?? dialog.querySelector('input, select') ?? dialog.querySelector('button');
    if (focusable instanceof HTMLElement) focusable.focus();
  });
  return { close, dialog };
}

function button(label, variant, onClick) {
  const b = document.createElement('button');
  b.className = `btn btn-motion ${variant}`;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Ask the user to pick one of several buttons. Resolves with the chosen `value`,
 * or `null` when dismissed (Escape / scrim click).
 * @param {{title: string, message: string, buttons: {label: string, value: string, variant?: string, primary?: boolean}[]}} opts
 */
export function choose({ title, message, buttons }) {
  return new Promise((resolve) => {
    let result = null;
    const body = document.createElement('div');
    body.className = 'modal__body';
    const p = document.createElement('p');
    p.className = 'modal__text';
    p.textContent = message;
    body.append(p);
    const footer = document.createElement('div');
    footer.className = 'modal__footer';
    const modal = openModal({ title, body, footer, className: 'modal-dialog--narrow', onClose: () => resolve(result) });
    for (const b of buttons) {
      const el = button(b.label, b.variant ?? (b.primary ? 'btn--primary' : 'btn--ghost'), () => {
        result = b.value;
        modal.close();
      });
      if (b.primary) el.autofocus = true;
      footer.append(el);
    }
  });
}

/** @returns {Promise<boolean>} */
export async function confirmDialog({ title, message, confirmLabel = 'OK', danger = false }) {
  const value = await choose({
    title,
    message,
    buttons: [
      { label: 'Batal', value: 'cancel' },
      { label: confirmLabel, value: 'ok', primary: !danger, variant: danger ? 'btn--danger' : undefined },
    ],
  });
  return value === 'ok';
}

/**
 * Single-line text prompt. `selectUntil` selects the name without its extension.
 * @returns {Promise<string|null>}
 */
export function promptDialog({ title, label, value = '', confirmLabel = 'OK', selectUntil }) {
  return new Promise((resolve) => {
    let result = null;
    const form = document.createElement('form');
    form.className = 'modal__body';
    const p = document.createElement('p');
    p.className = 'modal__text';
    p.textContent = label;
    const input = document.createElement('input');
    input.className = 'input';
    input.value = value;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.autofocus = true;
    form.append(p, input);
    const footer = document.createElement('div');
    footer.className = 'modal__footer';
    const modal = openModal({ title, body: form, footer, className: 'modal-dialog--narrow', onClose: () => resolve(result) });
    const submit = () => {
      const v = input.value.trim();
      if (!v) return;
      result = v;
      modal.close();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    footer.append(button('Batal', 'btn--ghost', () => modal.close()), button(confirmLabel, 'btn--primary', submit));
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(0, selectUntil ?? value.length);
    });
  });
}
