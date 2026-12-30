// Ejecuta el esquema real y el revisor sobre un Postgres en memoria.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { revisar } from '../worker/revisar.js';

const ANA = '00000000-0000-0000-0000-00000000000a', LUIS = '00000000-0000-0000-0000-00000000000b';
let db;
const como = async (id, sql, params) => {
  await db.query("select set_config('request.jwt.sub', $1, false)", [id]);
  await db.exec('set role authenticated');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
};
const proc = (id, titulo, mas = {}) => ({ id, referencia: id, titulo, descripcion: titulo, entidad: 'Alcaldía', departamento: 'Meta', ciudad: '', fase: 'observaciones', modalidad: '', tipo: '', valor: 5e9, publicado: '2026-12-20T10:00:00', cierre: '2099-01-15T12:00:00', codigo: '', codigos: ['72101500'], url: null, ...mas });
let recibidos, error;
const correr = (procesos) => { recibidos = []; return revisar({ db, procesos, hasta: '2026-12-23T10:00:00', registro: () => {}, enviar: async (d, m) => { if (error) throw error; recibidos.push([d.endpoint, m]); } }); };

before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;`);
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await db.query("insert into auth.users values ($1,'ana@ejemplo.test','{\"nombre\":\"Ana\"}'),($2,'luis@ejemplo.test','{}')", [ANA, LUIS]);
  await como(ANA, "insert into alertas(nombre, palabras, valor_min) values ('Puentes','{puente}', 3000000000)");
  await como(LUIS, "insert into alertas(nombre, areas) values ('Software','{software}')");
  await como(ANA, "select registrar_dispositivo('https://push.test/ana','k','a')");
});
test('la primera cuenta es administradora y nadie puede ascenderse', async () => {
  assert.deepEqual((await db.query('select rol from perfiles order by id')).rows.map((r) => r.rol), ['admin', 'usuario']);
  await assert.rejects(como(LUIS, "update perfiles set rol = 'admin'"));
  await assert.rejects(como(LUIS, "select cambiar_usuario($1, false, 'usuario')", [ANA]));
});
test('cada persona ve solo lo suyo', async () => {
  assert.deepEqual((await como(LUIS, 'select nombre from alertas')).map((r) => r.nombre), ['Software']);
  assert.equal((await como(LUIS, 'select * from perfiles')).length, 1);
  assert.equal((await como(ANA, 'select * from perfiles')).length, 2);
  assert.equal((await como(LUIS, 'select * from dispositivos')).length, 0);
  await assert.rejects(como(LUIS, "insert into alertas(usuario, nombre) values ($1, 'x')", [ANA]));
  await assert.rejects(como(LUIS, 'select * from avisos'));
});
test('avisa una vez, y otra cuando cambia la fase', async () => {
  const r = await correr([proc('P1', 'Construcción de puente'), proc('P2', 'Suministro de papel')]);
  assert.equal(r.coincidencias, 1);
  assert.equal(recibidos.length, 1);
  assert.match(recibidos[0][1].texto, /puente/);
  await correr([proc('P1', 'Construcción de puente')]);
  assert.equal(recibidos.length, 0);
  await correr([proc('P1', 'Construcción de puente', { fase: 'ofertas' })]);
  assert.equal(recibidos[0][1].titulo, 'Abierto para ofertas');
});
test('no avisa lo descartado y agrupa varios', async () => {
  await correr([proc('P1', 'x'), proc('P3', 'Un puente'), proc('P4', 'Papel')]);
  await como(ANA, "insert into marcas(proceso, estado) values ('P4','descartado')");
  await correr([proc('P4', 'Otro puente'), proc('P5', 'Puente A'), proc('P6', 'Puente B')]);
  assert.equal(recibidos.length, 1);
  assert.match(recibidos[0][1].titulo, /^2 procesos/);
});
test('si el envío falla se reintenta; si el dispositivo ya no existe se borra', async () => {
  error = Object.assign(new Error('x'), { statusCode: 500 });
  await correr([proc('P7', 'Puente C')]);
  error = null;
  await correr([proc('P7', 'Puente C')]);
  assert.equal(recibidos.length, 1);
  error = Object.assign(new Error('x'), { statusCode: 410 });
  await correr([proc('P8', 'Puente D')]);
  error = null;
  assert.equal((await db.query('select * from dispositivos')).rows.length, 0);
});
test('al corregir la alerta desaparece lo pendiente que ya no encaja', async () => {
  await correr([proc('P9', 'Puente E')]);
  const pendientes = async () => (await db.query('select proceso from avisos where enviado is null')).rows.map((r) => r.proceso);
  assert.deepEqual(await pendientes(), ['P9']);
  await como(ANA, "update alertas set palabras = '{tunel}'");
  await correr([proc('P9', 'Puente E')]);
  assert.deepEqual(await pendientes(), []);
});
test('una respuesta vacía de SECOP no borra la base', async () => {
  await assert.rejects(correr([]));
  assert.ok((await db.query('select * from procesos where abierto')).rows.length > 0);
});
test('una cuenta desactivada pierde el acceso', async () => {
  assert.ok((await como(LUIS, 'select * from procesos')).length > 0);
  await como(ANA, "select cambiar_usuario($1, false, 'usuario')", [LUIS]);
  assert.equal((await como(LUIS, 'select * from procesos')).length, 0);
  assert.equal((await como(LUIS, 'select * from alertas')).length, 0);
});
