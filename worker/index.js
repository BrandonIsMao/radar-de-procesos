import pg from 'pg';
import webpush from 'web-push';
import { descargarAbiertos, datosHasta } from '../web/secop.js';
import { revisar } from './revisar.js';

for (const v of ['DATABASE_URL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'APP_URL'])
  if (!process.env[v]) { console.error(`Falta configurar ${v}`); process.exit(1); }

webpush.setVapidDetails(process.env.APP_URL, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
const [procesos, hasta] = await Promise.all([descargarAbiertos(), datosHasta()]);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : { rejectUnauthorized: false } });
await db.connect();
try {
  await revisar({ db, procesos, hasta, enviar: (d, m) => webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(m), { TTL: 86400, timeout: 15000 }) });
} finally {
  await db.end();
}
