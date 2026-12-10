const THEME_KEY = 'stickify21_store_theme';

function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function applyTheme(theme, controls) {
  document.documentElement.dataset.theme = theme;
  controls.forEach(button => button.setAttribute('aria-pressed', String(theme === 'dark')));
}

export function applyDefaultTheme(theme, controls = document.querySelectorAll('[data-theme-toggle]')) {
  const saved = savedTheme();
  const selected = ['light','dark'].includes(saved) ? saved : theme;
  applyTheme(selected === 'dark' ? 'dark' : 'light', controls);
}

export function initTheme(controls = document.querySelectorAll('[data-theme-toggle]')) {
  applyDefaultTheme('light', controls);
  controls.forEach(button => button.addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(theme, controls);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The selection applies for this page even without persistence.
    }
  }));
}
