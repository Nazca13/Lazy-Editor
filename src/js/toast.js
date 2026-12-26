// Lightweight toasts (bottom-right, max 3, GPU enter/exit from motion.css).
const MAX_TOAST_COUNT = 3;
const DEFAULT_MS = 3500;
const ERROR_MS = 6000;

const stack = () => document.getElementById('toast-stack');

function dismiss(el) {
  if (el.classList.contains('is-leaving')) return;
  el.classList.add('is-leaving');
  // animationend never fires if animations are disabled; the timeout is the safety net.
  const remove = () => el.remove();
  el.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, 400);
}

/**
 * @param {string} message
 * @param {{type?: 'info'|'ok'|'warn'|'err', duration?: number, onClick?: () => void}} [opts]
 *   onClick: the toast becomes an action (e.g. "open the download page") before it closes.
 */
export function showToast(message, { type = 'info', duration, onClick } = {}) {
  const root = stack();
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast-item toast-item--${type}`;
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  el.textContent = message;
  el.addEventListener('click', () => {
    onClick?.();
    dismiss(el);
  });
  root.append(el);
  const live = [...root.children].filter((c) => !c.classList.contains('is-leaving'));
  for (const old of live.slice(0, Math.max(0, live.length - MAX_TOAST_COUNT))) dismiss(old);
  setTimeout(() => dismiss(el), duration ?? (type === 'err' ? ERROR_MS : DEFAULT_MS));
}

/** @param {unknown} err IpcError, Error or string */
export function showError(err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[lazy]', err);
  showToast(message, { type: 'err' });
}
