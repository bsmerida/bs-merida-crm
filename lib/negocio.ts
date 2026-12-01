// lib/negocio.ts
// Datos de contacto del negocio: una sola fuente de verdad. Antes cada lugar
// (feed a portales, PDF de fichas, emails de citas, ficha pública) tenía su
// propio valor "por si no hay variable de entorno" y se desincronizaban —
// p. ej. "duclaud.mx" (dominio que ya no resuelve) seguía como respaldo en
// varios archivos aunque el sitio real es duclaud.com.mx.
export const NEGOCIO = {
  name:     process.env.NEXT_PUBLIC_BUSINESS_NAME     || "Duclaud Bienes Raíces",
  website:  process.env.NEXT_PUBLIC_SITE_URL          || "https://www.duclaud.com.mx",
  domain:   "duclaud.com.mx",
  email:    process.env.NEXT_PUBLIC_BUSINESS_EMAIL    || "contacto@duclaud.com.mx",
  phone:    process.env.NEXT_PUBLIC_BUSINESS_PHONE    || "999 746 6272",
  phone2:   "8140101300",
  whatsapp: process.env.NEXT_PUBLIC_BUSINESS_WHATSAPP || "529997466272",
};
