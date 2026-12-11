import { t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { CONFIG } from '../config/config.js';
import { catalogMoney } from './cards.js';
import { finishesFor, sizesFor } from './catalog.js';

export const moneyMinor = value => catalogMoney(value / 100);
export const finishLabel = value => t(value === 'matte' ? 'finishMatte' : 'finishGlossy');
export const sizeLabel = value => CONFIG.STICKER_SIZES.find(size=>size.key===value)?.cm ?? '';
export const pickPrompt = () => '<option value="">' + t('studioSelect') + '</option>';
export const option = (value,label,selected,disabled=false) => '<option value="' + escapeHtml(value) + '"' + (value===selected?' selected':'') + (disabled?' disabled':'') + '>' + escapeHtml(label) + '</option>';
export const sizeOptions = (product, selected) => pickPrompt() + sizesFor(product).map(size=>option(size,sizeLabel(size),selected)).join('');
export const finishOptions = (product, selected) => pickPrompt() + finishesFor(product).map(finish=>option(finish,finishLabel(finish),selected)).join('');
export const paymentLabel = method => ({cod:t('studioCod'),instapay:'InstaPay',vodafone_cash:'Vodafone Cash'})[method];
export const cutLabel = value => t(value==='kiss-cut'?'studioKissCut':'studioDieCut');
export const studioHeader = (title, copy, next='') => `<div class="studio-heading">
  <div><a class="home-crumb" href="#/catalog">${t('navCatalog')}</a><h1 tabindex="-1">${t(title)}</h1><p>${t(copy)}</p></div>${next}
</div>`;
