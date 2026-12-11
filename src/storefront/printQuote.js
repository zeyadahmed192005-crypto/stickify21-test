import { t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { supportNumber } from './publicContent.js';
import { studioHeader } from './studioUi.js';

export function renderPrintQuote(root, settings) {
  const {href}=supportNumber(settings);
  const destination=href+'?text='+encodeURIComponent(t('studioPrintQuoteMessage'));
  root.innerHTML=studioHeader('studioPrintTitle','studioPrintQuoteIntro')+`
    <section class="studio-panel" aria-labelledby="print-quote-heading">
      <h2 id="print-quote-heading">${t('studioPrintQuoteDetails')}</h2>
      <p>${t('studioPrintQuoteArtwork')}</p>
      <a class="foundation-button primary" href="${escapeHtml(destination)}" target="_blank" rel="noopener noreferrer"
        aria-describedby="print-quote-channel">${t('studioPrintQuoteAction')}</a>
      <p class="studio-note" id="print-quote-channel">${t('studioPrintQuoteChannel')}</p>
    </section>`;
}
