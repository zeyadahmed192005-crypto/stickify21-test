import { initTheme } from './theme.js';

initTheme();

const adminLink = document.querySelector('[data-local-admin-link]');
if (adminLink && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  adminLink.setAttribute('href', 'admin.html');
}

const menu = document.querySelector('.store-menu');
menu?.addEventListener('click', event => {
  if (event.target.closest('a')) menu.open = false;
});
menu?.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

const searchPanel = document.querySelector('#store-search');
const searchToggle = document.querySelector('.mobile-search-toggle');
function setSearch(open) {
  searchPanel.classList.toggle('is-open', open);
  searchToggle.setAttribute('aria-expanded', String(open));
  if (open) searchPanel.querySelector('input').focus();
}
searchToggle?.addEventListener('click', () => setSearch(searchToggle.getAttribute('aria-expanded') === 'false'));
searchPanel?.addEventListener('keydown', event => {
  if (event.key === 'Escape' && searchPanel.classList.contains('is-open')) {
    setSearch(false);
    searchToggle.focus();
  }
});
document.querySelector('[data-mobile-favorites]')?.addEventListener('click', () => {
  document.querySelector('#wishlist-nav-btn')?.click();
});
