import pg from 'pg';
import { crearEnvio } from './envio.js';
import { descargarAbiertos, datosHasta } from '../web/secop.js';
import { revisar } from './revisar.js';

for (const v of ['DATABASE_URL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'APP_URL'])
  if (!process.env[v]) { console.error(`Falta configurar ${v}`); process.exit(1); }

const [procesos, hasta] = await Promise.all([descargarAbiertos(), datosHasta()]);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : { rejectUnauthorized: false } });
await db.connect();
try {
  await revisar({ db, procesos, hasta, enviar: crearEnvio(process.env) });
} finally {
  await db.end();
}
