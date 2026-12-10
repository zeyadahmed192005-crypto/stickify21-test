const openOverlays = new Map();
const tabbable = 'a[href], button, input, select, textarea, summary, [tabindex]';

export function openOverlay(dialog, onClose, { initialFocus, fallbackFocus } = {}) {
  const focusStart = () => (initialFocus || dialog.querySelector('button') || dialog).focus();
  if (openOverlays.has(dialog)) {
    if (!dialog.contains(document.activeElement)) focusStart();
    return;
  }
  const opener = document.activeElement;
  const inerted = [];
  for (let branch = dialog; branch !== document.body; branch = branch.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling === branch || sibling.inert || sibling.matches('script, [data-overlay-live]')) continue;
      sibling.inert = true;
      inerted.push(sibling);
    }
  }

  const keyboard = new AbortController();
  openOverlays.set(dialog, { opener, inerted, keyboard, fallbackFocus });
  dialog.classList.remove('hidden');
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll(tabbable)].filter(control =>
        control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length &&
        !control.closest('[inert]') && getComputedStyle(control).visibility === 'visible');
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;
      if (!first || !dialog.contains(active) || active === dialog || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  }, { signal: keyboard.signal });
  focusStart();
}

export function closeOverlay(dialog, restoreFocus = true) {
  const overlay = openOverlays.get(dialog);
  if (!overlay) return;
  openOverlays.delete(dialog);
  overlay.keyboard.abort();
  dialog.classList.add('hidden');
  overlay.inerted.forEach(element => { element.inert = false; });
  if (!restoreFocus) return;
  if (overlay.opener !== document.body && overlay.opener.isConnected) overlay.opener.focus({ preventScroll: true });
  if (document.activeElement === document.body) overlay.fallbackFocus?.()?.focus({ preventScroll: true });
}

export function closeAllOverlays() {
  [...openOverlays.keys()].reverse().forEach(dialog => closeOverlay(dialog, false));
}
