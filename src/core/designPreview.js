import { initI18n, setLanguage } from '../i18n/index.js';
import { initTheme } from './theme.js';

const copy = {
  ar: {
    skip:'انتقل إلى المعاينة', nav:'أقسام نظام التصميم', palette:'الألوان', components:'المكوّنات',
    dark:'الوضع الداكن', title:'نظام تصميم STICKIFY 21', intro:'معاينة للألوان والخطوط وأدوات الاختيار بأعمال من كتالوج STICKIFY 21.',
    view:'جرّب المكوّنات', orange:'برتقالي STICKIFY 21', ink:'أسود حبر', paper:'ورق دافئ', panel:'سطح المكوّنات',
    sample:'ديناصور أخضر صغير', sampleProduct:'استيكر من كتالوج الأنمي والكرتون.', openCatalog:'افتح الكتالوج',
    variant:'خيارات الاستيكر', designName:'اسم التصميم', required:'اكتب اسم التصميم.',
    size:'المقاس', cm:'سم', finish:'التشطيب', matte:'مطفي', glossy:'لامع', quantity:'الكمية', apply:'عاين الاختيار',
    states:'حالات المكوّنات', empty:'مفيش باقات محفوظة حاليًا.', available:'متاح للطلب', options:'خيارات المعاينة',
    showProgress:'اعرض تقدّم الباقة', bundleProgress:'تقدّم الباقة', upload:'اختيار ملف', chooseArtwork:'الصورة',
    openDialog:'افتح نافذة المعاينة', dialog:'معاينة نافذة حوار', dialogBody:'تقدر تقفل النافذة بزر Escape أو بزر الإغلاق.',
    close:'إغلاق', back:'الرجوع للمتجر', switchTo:'Switch to English', language:'EN',
  },
  en: {
    skip:'Skip to the preview', nav:'Design system sections', palette:'Palette', components:'Components',
    dark:'Dark mode', title:'STICKIFY 21 design system', intro:'Explore the colors, type and controls with artwork from the STICKIFY 21 catalog.',
    view:'Try the components', orange:'STICKIFY 21 orange', ink:'Ink black', paper:'Warm paper', panel:'Component surface',
    sample:'Little green dinosaur', sampleProduct:'A sticker from the Anime & Cartoons collection.', openCatalog:'Open the catalog',
    variant:'Sticker options', designName:'Design name', required:'Enter a design name.',
    size:'Size', cm:'cm', finish:'Finish', matte:'Matte', glossy:'Glossy', quantity:'Quantity', apply:'Preview selection',
    states:'Component states', empty:'No saved bundles yet.', available:'Available to order', options:'Preview options',
    showProgress:'Show bundle progress', bundleProgress:'Bundle progress', upload:'File picker', chooseArtwork:'Artwork',
    openDialog:'Open the preview dialog', dialog:'Dialog preview', dialogBody:'Use Escape or the close button to return to the preview.',
    close:'Close', back:'Back to the store', switchTo:'التبديل للعربية', language:'عربي',
  },
};

let language = initI18n();
const languageButton = document.querySelector('#preview-language');
const themeButton = document.querySelector('[data-theme-toggle]');
const dialogButton = document.querySelector('#open-dialog');
const dialog = document.querySelector('#preview-dialog');
const form = document.querySelector('#preview-form');
const designName = form.elements.namedItem('designName');
const error = document.querySelector('#preview-error');
const result = document.querySelector('#variant-result');
const panelHex = document.querySelector('#panel-hex');
let selection;

function renderSelection() {
  if (!selection) return;
  const labels = copy[language];
  result.textContent = [selection.name, selection.size + ' ' + labels.cm, labels[selection.finish], labels.quantity + ' ' + selection.quantity].join(' · ');
}

function renderCopy() {
  const labels = copy[language];
  document.title = labels.title;
  document.querySelectorAll('[data-copy]').forEach(node => {
    node.textContent = labels[node.dataset.copy];
  });
  document.querySelectorAll('[data-copy-aria]').forEach(node => {
    node.setAttribute('aria-label', labels[node.dataset.copyAria]);
  });
  languageButton.textContent = labels.language;
  languageButton.setAttribute('aria-label', labels.switchTo);
  renderSelection();
}

function renderSurface() {
  panelHex.textContent = document.documentElement.dataset.theme === 'dark' ? '#242424' : '#FFFFFF';
}

initTheme();
renderCopy();
renderSurface();
themeButton.addEventListener('click', renderSurface);
languageButton.addEventListener('click', () => {
  language = language === 'ar' ? 'en' : 'ar';
  setLanguage(language);
  const url = new URL(location.href);
  url.searchParams.set('lang', language);
  history.replaceState(history.state, '', url);
  renderCopy();
});

designName.addEventListener('invalid', () => {
  error.hidden = false;
  designName.setAttribute('aria-invalid', 'true');
});
designName.addEventListener('input', () => {
  designName.setCustomValidity(designName.value.trim() ? '' : copy[language].required);
  if (!designName.validity.valid) return;
  error.hidden = true;
  designName.removeAttribute('aria-invalid');
});
form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  selection = {
    name:data.get('designName').trim(),
    size:data.get('size'),
    finish:data.get('finish'),
    quantity:data.get('quantity'),
  };
  renderSelection();
});

dialogButton.addEventListener('click', () => dialog.showModal());
dialog.addEventListener('close', () => dialogButton.focus());

document.querySelector('#show-progress').addEventListener('change', event => {
  document.querySelector('#progress-example').hidden = !event.target.checked;
});
document.querySelector('#preview-file').addEventListener('change', event => {
  document.querySelector('#preview-file-name').textContent = event.target.files[0]?.name ?? '';
});
