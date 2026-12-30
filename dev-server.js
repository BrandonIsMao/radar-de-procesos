// Servidor local mínimo para probar la web app: node dev-server.js
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('./web', import.meta.url));
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

createServer(async (req, res) => {
  try {
    const ruta = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const archivo = normalize(join(raiz, ruta.endsWith('/') ? ruta + 'index.html' : ruta));
    if (!archivo.startsWith(raiz + sep)) throw new Error('fuera de la carpeta');
    // En local siempre se usa el modo prueba, para no tocar las cuentas reales.
    const datos = ruta === '/config.js' ? "export const CONFIG = { supabaseUrl: '', supabaseKey: '', vapidPublica: '' };" : await readFile(archivo);
    res.writeHead(200, { 'content-type': `${tipos[extname(archivo)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store' });
    res.end(datos);
  } catch {
    res.writeHead(404).end('No encontrado');
  }
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173'));
