// Una revisión completa: guarda los procesos abiertos, cruza alertas y avisa.
// `db` solo necesita query(sql, params); `enviar(dispositivo, mensaje)` manda el push.
import { mejorCoincidencia } from '../web/motor.js';

const COLUMNAS = 'referencia, titulo, descripcion, entidad, departamento, ciudad, fase, modalidad, tipo, valor, publicado, cierre, codigo, codigos, url';

export async function revisar({ db, procesos, hasta, enviar, registro = console.log }) {
  // Si la fuente está recargando puede venir vacía: mejor fallar que dar todo por cerrado.
  if (!procesos.length) throw new Error('SECOP no devolvió procesos abiertos; no se cambió nada.');

  await db.query(`insert into public.procesos (id, ${COLUMNAS})
    select id, ${COLUMNAS} from jsonb_to_recordset($1::jsonb) as x(id text, referencia text, titulo text, descripcion text, entidad text, departamento text, ciudad text, fase text, modalidad text, tipo text, valor numeric, publicado timestamp, cierre timestamp, codigo text, codigos text[], url text)
    on conflict (id) do update set (${COLUMNAS}, abierto) = (${COLUMNAS.split(', ').map((c) => `excluded.${c}`).join(', ')}, true)`, [JSON.stringify(procesos)]);
  await db.query('update public.procesos set abierto = false where abierto and not (id = any($1::text[]))', [procesos.map((p) => p.id)]);
  await db.query(`delete from public.procesos p where not abierto and cierre < (now() at time zone 'America/Bogota') - interval '60 days' and not exists (select 1 from public.marcas m where m.proceso = p.id and m.estado = 'guardado')`);
  await db.query(`insert into public.estado_sistema(id, ultima_revision, datos_hasta, abiertos) values (1, now(), $1, $2)
    on conflict (id) do update set ultima_revision = now(), datos_hasta = excluded.datos_hasta, abiertos = excluded.abiertos`, [hasta, procesos.length]);

  const { rows: alertas } = await db.query('select a.*, a.valor_min::float8 as valor_min, a.valor_max::float8 as valor_max from public.alertas a join public.perfiles p on p.id = a.usuario where a.activa and p.activo');
  const { rows: marcas } = await db.query("select usuario, proceso from public.marcas where estado = 'descartado'");
  const descartados = new Set(marcas.map((m) => `${m.usuario}|${m.proceso}`));
  const porUsuario = new Map();
  for (const a of alertas) porUsuario.set(a.usuario, [...(porUsuario.get(a.usuario) ?? []), a]);

  const nuevos = [];
  for (const [usuario, suyas] of porUsuario)
    for (const p of procesos) {
      if (descartados.has(`${usuario}|${p.id}`)) continue;
      const r = mejorCoincidencia(p, suyas);
      if (r) nuevos.push({ usuario, proceso: p.id, fase: p.fase, puntaje: r.puntaje, motivos: r.motivos });
    }
  // Lo pendiente se recalcula: si la persona corrigió su alerta, no recibe lo que ya no encaja.
  await db.query('delete from public.avisos where enviado is null');
  await db.query(`insert into public.avisos(usuario, proceso, fase, puntaje, motivos)
    select usuario, proceso, fase, puntaje, motivos from jsonb_to_recordset($1::jsonb) as x(usuario uuid, proceso text, fase text, puntaje int, motivos text[])
    on conflict do nothing`, [JSON.stringify(nuevos)]);

  const { rows: pendientes } = await db.query(`select a.usuario, a.proceso, a.fase, p.titulo, p.entidad
    from public.avisos a join public.procesos p on p.id = a.proceso join public.perfiles u on u.id = a.usuario
    where a.enviado is null and p.abierto and p.fase = a.fase and u.activo and exists (select 1 from public.dispositivos d where d.usuario = a.usuario)
    order by a.puntaje desc, p.cierre`);
  const grupos = new Map();
  for (const x of pendientes) grupos.set(x.usuario, [...(grupos.get(x.usuario) ?? []), x]);

  let enviados = 0, fallidos = 0;
  for (const [usuario, xs] of grupos) {
    const { rows: dispositivos } = await db.query('select endpoint, p256dh, auth from public.dispositivos where usuario = $1', [usuario]);
    const mensaje = crearMensaje(xs);
    let llego = false;
    for (const d of dispositivos) {
      try {
        await enviar(d, mensaje);
        llego = true; enviados++;
      } catch (e) {
        fallidos++;
        // 404/410: la persona desinstaló la app o quitó el permiso.
        if (e.statusCode === 404 || e.statusCode === 410) await db.query('delete from public.dispositivos where endpoint = $1', [d.endpoint]);
        else registro(`Un aviso no se pudo enviar (código ${e.statusCode ?? 'desconocido'}); se reintentará.`);
      }
    }
    if (llego) await db.query('update public.avisos set enviado = now() where usuario = $1 and enviado is null and (proceso, fase) in (select * from unnest($2::text[], $3::text[]))', [usuario, xs.map((x) => x.proceso), xs.map((x) => x.fase)]);
  }
  const resumen = { procesos: procesos.length, alertas: alertas.length, coincidencias: nuevos.length, enviados, fallidos };
  registro(JSON.stringify(resumen));
  return resumen;
}

export function crearMensaje(xs) {
  const corto = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  const [x] = xs;
  if (xs.length === 1) return { titulo: x.fase === 'ofertas' ? 'Abierto para ofertas' : 'Proceso que te puede interesar', texto: `${corto(x.titulo, 110)} · ${corto(x.entidad, 50)}`, url: `./#proceso/${encodeURIComponent(x.proceso)}` };
  return { titulo: `${xs.length} procesos nuevos para ti`, texto: xs.slice(0, 3).map((y) => `• ${corto(y.titulo, 60)}`).join('\n'), url: './#inicio' };
}
