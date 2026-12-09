/* global __APP_VERSION__ */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const mailbox = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim();
export const SUPPORT_URL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(mailbox)
  ? `mailto:${mailbox}?subject=${encodeURIComponent('SJSU Student Support feedback')}&body=${encodeURIComponent(`App version: ${APP_VERSION}\n\n`)}`
  : null;
