import { CONFIG } from './config.js';

// Owner-managed public facts. Empty fields are omitted from the storefront.
export const SITE_URL = CONFIG.SITE_URL;
export const PUBLIC_SITE = {
  delivery: null, // TODO: { ar, en } confirmed delivery timeframe in working days.
  paymentMethods: null, // TODO: { ar, en } approved public list.
  location: null, // TODO: { ar, en } public business location.
  telephone: '', // TODO: public telephone in international format, if different from WhatsApp.
  instagram: '', // TODO: public profile URL.
  facebook: '', // TODO: public page URL.
  email: '', // TODO: public support email.
  gallery: [], // TODO: approved local photos with consent and bilingual captions.
  reviews: [], // TODO: genuine customer reviews with consent and bilingual copy if available.
};
