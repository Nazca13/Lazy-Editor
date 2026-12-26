// GPU-only motion helpers: sliding indicator, drawer toggle, ghost splitter.

/** Run `cb` once after `el`'s transition ends, or after `maxMs` if it never fires. */
export function afterTransition(el, cb, maxMs = 320) {
  let done = false;
  const finish = (e) => {
    if (done || (e && e.target !== el)) return;
    done = true;
    el.removeEventListener('transitionend', finish);
    cb();
  };
  el.addEventListener('transitionend', finish);
  setTimeout(finish, maxMs);
}

/** Slide the 1px-wide indicator under `tab` with translate3d + scaleX (zero reflow). */
export function moveTabIndicator(indicator, tab) {
  if (!tab) {
    indicator.style.transform = 'translate3d(0,0,0) scaleX(0)';
    return;
  }
  indicator.style.transform = `translate3d(${tab.offsetLeft}px,0,0) scaleX(${tab.offsetWidth})`;
}

/** Subtle content cross-fade after a tab switch (Web Animations: no class toggling/reflow). */
export function pulseEnter(el) {
  if (document.documentElement.dataset.reducedMotion === 'true') return;
  el.animate(
    [
      { opacity: 0.9, transform: 'translate3d(0,3px,0)' },
      { opacity: 1, transform: 'translate3d(0,0,0)' },
    ],
    { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
}

/**
 * Drawer pattern from MOTION_AND_PERFORMANCE.md §4.3: animate transform/opacity
 * only, and change the layout exactly once (before opening / after closing).
 * @param {HTMLElement} panel element carrying `.is-closed`
 * @param {boolean} open
 * @param {{applyLayout: (open: boolean) => void, onDone?: () => void}} hooks
 */
export function toggleDrawer(panel, open, { applyLayout, onDone }) {
  panel.classList.add('is-animating');
  if (open) {
    applyLayout(true);
    // Next frame so the browser registers the closed state before sliding in.
    requestAnimationFrame(() => {
      panel.classList.remove('is-closed');
      afterTransition(panel, () => {
        panel.classList.remove('is-animating');
        onDone?.();
      });
    });
  } else {
    panel.classList.add('is-closed');
    afterTransition(panel, () => {
      panel.classList.remove('is-animating');
      applyLayout(false);
      onDone?.();
    });
  }
}

/**
 * Ghost-guide resize: only a 2px line moves during the drag; the real size is
 * applied once on pointerup so CodeMirror/xterm never re-layout per frame.
 * @param {HTMLElement} splitter
 * @param {{axis: 'x'|'y', min: () => number, max: () => number, toSize: (pos: number) => number, onCommit: (size: number) => void}} opts
 */
export function attachGhostResize(splitter, { axis, min, max, toSize, onCommit }) {
  splitter.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    splitter.setPointerCapture(down.pointerId);
    const ghost = document.createElement('div');
    ghost.className = `resize-ghost resize-ghost--${axis === 'x' ? 'vertical' : 'horizontal'}`;
    document.body.append(ghost);

    let pos = axis === 'x' ? down.clientX : down.clientY;
    let frame = 0;
    const clampPos = (p) => {
      const size = Math.min(max(), Math.max(min(), toSize(p)));
      // Convert the clamped size back to a screen position for the ghost line.
      return { size, screen: p + (size - toSize(p)) * (axis === 'x' ? 1 : -1) };
    };
    const paint = () => {
      frame = 0;
      const { screen } = clampPos(pos);
      ghost.style.transform = axis === 'x' ? `translate3d(${screen}px,0,0)` : `translate3d(0,${screen}px,0)`;
    };
    paint();
    requestAnimationFrame(() => ghost.classList.add('is-active'));

    const move = (e) => {
      pos = axis === 'x' ? e.clientX : e.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const up = () => {
      splitter.removeEventListener('pointermove', move);
      splitter.removeEventListener('pointerup', up);
      splitter.removeEventListener('pointercancel', up);
      if (frame) cancelAnimationFrame(frame);
      ghost.remove();
      onCommit(Math.round(clampPos(pos).size));
    };
    splitter.addEventListener('pointermove', move);
    splitter.addEventListener('pointerup', up);
    splitter.addEventListener('pointercancel', up);
  });
}
