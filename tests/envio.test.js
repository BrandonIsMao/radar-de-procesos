// Usa la librería real, sin enviar nada: detecta cambios incompatibles al actualizarla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import pg from 'pg';
import { configurarConexion } from '../worker/conexion.js';
import { crearEnvio, prepararEnvio } from '../worker/envio.js';

test('cifra y firma un aviso con la librería real', async () => {
  const k = generateVAPIDKeys(), e = createECDH('prime256v1');
  e.generateKeys();
  const env = { APP_URL: 'https://ejemplo.test/', VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey };
  const d = await prepararEnvio(env, { endpoint: 'https://push.test/x', p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }, { titulo: 'Atención' });
  assert.equal(d.endpoint, 'https://push.test/x');
  assert.match(d.headers.Authorization, /^vapid t=/);
  assert.ok(d.body.length > 0 && !Buffer.from(d.body).includes('Atenci'));
  assert.equal(typeof crearEnvio(env), 'function');
});
test('la contraseña llega intacta a Postgres aunque tenga símbolos', () => {
  const clave = 'a%2/b@c:d#e?f)g i';
  const c = new pg.Client(configurarConexion({ DATABASE_URL: 'postgresql://postgres.ref@ejemplo.test:5432/postgres', DATABASE_PASSWORD: clave }));
  assert.deepEqual([c.user, c.host, c.port, c.database, c.password], ['postgres.ref', 'ejemplo.test', 5432, 'postgres', clave]);
});
