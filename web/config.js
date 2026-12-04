// Datos públicos de los proyectos Supabase (la clave "publishable/anon" es pública por diseño:
// los permisos los controla la base con Row Level Security). NUNCA poner aquí la service_role.
//
// Dos bases:
//  · REAL ("Boxtainer"): la usa solo la app publicada en boxtainerapp.vercel.app.
//  · PRUEBA ("Boxtainer prueba"): la usan las vistas previas de Vercel (la dirección propia de cada PR),
//    la compu del programador (localhost) y cualquier otra dirección. Ahí se corre primero cada migración nueva.
// Ver docs/migraciones.md.
(function () {
  const REAL = {
    url: 'https://hdmpauhoeznoowxmgbwn.supabase.co',
    key: 'sb_publishable_DhhrqEFKTDXqPs9FWuGMWA_uU-gJqLz',
  };
  const PRUEBA = {
    url: '', // https://<referencia del proyecto Boxtainer prueba>.supabase.co
    key: 'sb_publishable_iSdoXSavUNmTlv4gRMkSmA_QBXTeqAZ', // Boxtainer prueba (Project Settings → API Keys)
  };
  // Direcciones que usan la base REAL. Si algún día la app tiene dominio propio, agregarlo acá.
  const DIRECCIONES_REALES = ['boxtainerapp.vercel.app'];

  const esReal = DIRECCIONES_REALES.includes(location.hostname);
  const hayPrueba = !!(PRUEBA.url && PRUEBA.key);
  const base = esReal || !hayPrueba ? REAL : PRUEBA;
  window.SUPABASE_URL = base.url;
  window.SUPABASE_KEY = base.key;
  window.BASE_DE_PRUEBA = base === PRUEBA;

  // Cartel fijo para que nadie confunda una vista previa con la app real
  if (!esReal) {
    const texto = window.BASE_DE_PRUEBA
      ? '🧪 VISTA PREVIA · BASE DE PRUEBA (datos inventados)'
      : '⚠️ VISTA PREVIA CONECTADA A LA BASE REAL: falta cargar la base de prueba en web/config.js';
    const poner = () => {
      if (document.getElementById('cartel-base')) return;
      const d = document.createElement('div');
      d.id = 'cartel-base';
      d.textContent = texto;
      d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;pointer-events:none;text-align:center;'
        + 'font:600 12px/1.2 system-ui,sans-serif;padding:4px 8px;color:#fff;opacity:.92;'
        + 'background:' + (window.BASE_DE_PRUEBA ? '#7c3aed' : '#dc2626');
      document.body.appendChild(d);
    };
    if (document.body) poner(); else document.addEventListener('DOMContentLoaded', poner);
  }
})();
// Clave pública para los avisos al celular (Web Push). La privada va solo en Supabase (función avisar-pedido).
window.VAPID_PUBLIC = 'BB4DyptBf8Faxc7IZ5SXF71dpvVWfbVxeBfSA8bI3cJXhYvjAbnDrQDOlSQEvdTiUK3SFoBsAoyUtwaTcBRtS2U';
