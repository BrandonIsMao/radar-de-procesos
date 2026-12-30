import { AREAS, DEPARTAMENTOS } from './catalogo.js';
import { consejos, mejorCoincidencia, normalizar, prepararProceso, puntuarArea } from './motor.js';
import { BUSCADOR_PUBLICO } from './secop.js';
import { crearAlmacen } from './almacen.js';
import { CONFIG } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FASES = { borrador: 'En preparación', observaciones: 'Recibe observaciones', manifestacion: 'Manifestación de interés', ofertas: 'Recibe ofertas' };
const CIERRES = { borrador: 'para el cierre previsto', observaciones: 'para el cierre previsto', manifestacion: 'para el cierre', ofertas: 'para ofertar' };
const pesos = (n) => (n > 0 ? new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n) : 'Sin valor publicado');
const fecha = (f) => new Date(f + '-05:00');
const fechaCorta = (f, hora) => (f ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', year: 'numeric', ...(hora && { hour: 'numeric', minute: '2-digit' }) }).format(fecha(f)) : 'Sin fecha');
const diasPara = (f) => Math.floor((fecha(f) - Date.now()) / 864e5);
const oracion = (t) => { const s = String(t ?? '').replace(/;/g, ','); return s.length > 12 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s; };

let db, yo, E = { procesos: [], hasta: null, alertas: [], marcas: new Map(), coinciden: new Map(), error: null, listo: false };
let filtro = { texto: '', area: '', depto: '', orden: 'cierre', cuantos: 40 };

let relojAviso;
function avisar(texto) { const a = $('#aviso'); a.textContent = texto; a.classList.add('visible'); clearTimeout(relojAviso); relojAviso = setTimeout(() => a.classList.remove('visible'), 4000); }
const errorLegible = (e) => {
  const m = String(e?.message ?? e);
  if (/invalid login/i.test(m)) return 'El correo o la contraseña no coinciden.';
  if (/not confirmed/i.test(m)) return 'Falta confirmar el correo: abre el enlace que te enviamos.';
  if (/already registered/i.test(m)) return 'Ya existe una cuenta con ese correo.';
  if (/password/i.test(m)) return 'La contraseña no cumple los requisitos: usa al menos 8 caracteres.';
  if (/fetch|network|timeout|timed out/i.test(m)) return 'No hay conexión con el servicio. Revisa tu internet e intenta de nuevo.';
  return m;
};

async function cargar() {
  E.error = null;
  try {
    const [datos, alertas, marcas] = await Promise.all([db.procesos(), db.alertas(), db.marcas()]);
    Object.assign(E, datos, { alertas, marcas });
  } catch (e) { E.error = errorLegible(e); }
  E.listo = true;
  cruzar();
}
function cruzar() {
  E.coinciden = new Map();
  for (const p of E.procesos) { const r = mejorCoincidencia(p, E.alertas); if (r) E.coinciden.set(p.id, r); }
}
async function recargarAlertas() { E.alertas = await db.alertas(); cruzar(); }

// ---------- Piezas ----------
function plazo(p) {
  const d = diasPara(p.cierre);
  const n = d < 1 ? 'Hoy' : d;
  return `<div class="plazo ${d < 3 ? 'urgente' : d < 8 ? 'pronto' : ''}"><strong>${d < 1 ? '&lt;24' : n}</strong><span>${d < 1 ? 'horas' : d === 1 ? 'día' : 'días'}</span></div>`;
}
function tarjeta(p) {
  const r = E.coinciden.get(p.id), guardado = E.marcas.get(p.id) === 'guardado';
  return `<li class="tarjeta"><a href="#proceso/${encodeURIComponent(p.id)}">${plazo(p)}<div class="cuerpo">
    <p class="fase ${p.fase}">${FASES[p.fase]}${guardado ? ' · Guardado' : ''}</p>
    <h3>${esc(oracion(p.descripcion.length > p.titulo.length ? p.descripcion : p.titulo))}</h3>
    <p class="entidad">${esc(p.entidad)} · ${esc(p.departamento)}</p>
    <p class="valor">${pesos(p.valor)}</p>${r ? `<p class="motivo">${esc(r.motivos[0])}</p>` : ''}</div></a></li>`;
}
const frescura = () => {
  if (!E.hasta) return '';
  const d = Math.floor((Date.now() - fecha(E.hasta)) / 864e5);
  return `<p class="frescura ${d >= 3 ? 'atraso' : ''}">SECOP ha publicado datos hasta el ${fechaCorta(E.hasta)}${d >= 3 ? `, ${d} días de retraso. Los procesos más recientes aún no aparecen.` : '.'}</p>`;
};
const vacio = (t, x, accion = '') => `<div class="vacio"><h2>${t}</h2><p>${x}</p>${accion}</div>`;
const fallo = () => vacio('No se pudo consultar', esc(E.error), '<button class="boton" data-accion="reintentar">Reintentar</button>');

// ---------- Pantallas ----------
function inicio() {
  if (!E.alertas.length) return vacio('¿Qué procesos buscas?', 'Crea tu primera alerta: elige las áreas en las que trabajas y aquí verás solo lo que encaja.', '<a class="boton" href="#alerta/nueva">Crear mi alerta</a>') + (E.error ? fallo() : '');
  if (E.error) return fallo();
  const xs = E.procesos.filter((p) => E.coinciden.has(p.id) && E.marcas.get(p.id) !== 'descartado')
    // Lo que cierra en menos de 2 días va al final: casi no hay tiempo de participar.
    .sort((a, b) => (diasPara(a.cierre) < 2) - (diasPara(b.cierre) < 2) || E.coinciden.get(b.id).puntaje - E.coinciden.get(a.id).puntaje || a.cierre.localeCompare(b.cierre));
  const cab = `<header><h1>Para ti</h1><p class="sub">${xs.length} de ${E.procesos.length} procesos abiertos encajan con tus alertas</p>${frescura()}</header>`;
  return cab + (xs.length ? `<ul class="lista">${xs.map(tarjeta).join('')}</ul>` : vacio('Nada por ahora', 'Ningún proceso abierto encaja. Prueba con más áreas o con el nivel “Amplio”.', '<a class="boton" href="#alertas">Ajustar alertas</a>'));
}
function filtrados() {
  const q = normalizar(filtro.texto).split(' ').filter(Boolean), area = AREAS.find((a) => a.id === filtro.area);
  return E.procesos.filter((p) => {
    if (filtro.depto && p.departamento !== filtro.depto) return false;
    if (q.length) { const t = normalizar(`${p.titulo} ${p.descripcion} ${p.entidad} ${p.ciudad} ${p.referencia}`); if (!q.every((x) => t.includes(x))) return false; }
    if (area) { const r = puntuarArea(area, prepararProceso(p)); if (!r || r.puntos < 30) return false; }
    return true;
  }).sort((a, b) => (filtro.orden === 'valor' ? b.valor - a.valor : filtro.orden === 'reciente' ? (b.publicado ?? '').localeCompare(a.publicado ?? '') : a.cierre.localeCompare(b.cierre)));
}
const opciones = (xs, v) => xs.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
function resultados() {
  const xs = filtrados();
  return `<p class="sub" role="status">${xs.length} ${xs.length === 1 ? 'proceso' : 'procesos'}</p>` + (xs.length
    ? `<ul class="lista">${xs.slice(0, filtro.cuantos).map(tarjeta).join('')}</ul>${xs.length > filtro.cuantos ? '<button class="boton suave ancho" data-accion="mas">Ver más</button>' : ''}`
    : vacio('Sin resultados', 'Quita algún filtro o prueba otra palabra.'));
}
function explorar() {
  if (E.error) return fallo();
  return `<header><h1>Explorar</h1>${frescura()}</header>
  <form class="filtros" id="filtros"><input type="search" name="texto" aria-label="Buscar" placeholder="Objeto, entidad o municipio" value="${esc(filtro.texto)}">
  <select name="area" aria-label="Área">${opciones([['', 'Todas las áreas'], ...AREAS.map((a) => [a.id, a.nombre])], filtro.area)}</select>
  <select name="depto" aria-label="Departamento">${opciones([['', 'Todo el país'], ...DEPARTAMENTOS.map((d) => [d, d])], filtro.depto)}</select>
  <select name="orden" aria-label="Orden">${opciones([['cierre', 'Cierran primero'], ['reciente', 'Más recientes'], ['valor', 'Mayor valor']], filtro.orden)}</select></form>
  <div id="resultados">${resultados()}</div>`;
}
function guardados() {
  const ids = [...E.marcas].filter(([, v]) => v === 'guardado').map(([k]) => k);
  const xs = E.procesos.filter((p) => ids.includes(p.id)).sort((a, b) => a.cierre.localeCompare(b.cierre));
  return `<header><h1>Guardados</h1></header>${xs.length ? `<ul class="lista">${xs.map(tarjeta).join('')}</ul>` : vacio('Aún no guardas procesos', 'Abre un proceso y toca “Guardar” para seguirlo aquí hasta que cierre.')}`;
}
function proceso(id) {
  const p = E.procesos.find((x) => x.id === id);
  if (!p) return E.error ? fallo() : vacio('Este proceso ya no está abierto', 'Pudo cerrarse, cancelarse o adjudicarse.', '<a class="boton" href="#inicio">Volver al inicio</a>');
  const r = E.coinciden.get(id), m = E.marcas.get(id);
  const dato = (k, v) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
  return `<article class="detalle"><button class="volver" data-accion="volver">← Volver</button>
    <p class="fase ${p.fase}">${FASES[p.fase]}</p><h1>${esc(oracion(p.titulo))}</h1>
    <div class="franja">${plazo(p)}<p>${CIERRES[p.fase]}<br><b>${fechaCorta(p.cierre, true)}</b></p></div>
    ${p.fase === 'observaciones' ? '<p class="nota">Todavía no es el pliego definitivo: es el momento de leer el proyecto de pliego, enviar observaciones y preparar documentos.</p>' : ''}
    ${p.fase === 'borrador' ? '<p class="nota">La entidad aún lo está preparando. Puede cambiar o no llegar a publicarse.</p>' : ''}
    ${r ? `<section class="porque"><h2>Por qué te lo mostramos</h2><ul>${r.motivos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
    <p class="objeto">${esc(oracion(p.descripcion))}</p>
    <dl>${dato('Entidad', p.entidad)}${dato('Lugar', [p.ciudad, p.departamento].filter((x) => x && x !== 'No Definido').join(', '))}${dato('Valor', pesos(p.valor))}${dato('Modalidad', p.modalidad)}${dato('Tipo de contrato', p.tipo)}${dato('Publicado', p.publicado && fechaCorta(p.publicado))}${dato('Referencia', p.referencia)}</dl>
    <div class="acciones">${p.url ? `<a class="boton" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Abrir en SECOP II</a>`
      : `<button class="boton" data-accion="copiar" data-ref="${esc(p.referencia)}">Copiar referencia</button><a class="boton suave" href="${esc(BUSCADOR_PUBLICO)}" target="_blank" rel="noopener noreferrer">Buscar en SECOP II</a>`}
    <button class="boton suave" data-accion="marcar" data-id="${esc(id)}" data-estado="${m === 'guardado' ? '' : 'guardado'}">${m === 'guardado' ? 'Quitar de guardados' : 'Guardar'}</button>
    <button class="boton suave" data-accion="marcar" data-id="${esc(id)}" data-estado="${m === 'descartado' ? '' : 'descartado'}">${m === 'descartado' ? 'Volver a mostrar' : 'No me interesa'}</button></div>
    ${p.url ? '' : '<p class="ayuda">SECOP no publicó un enlace directo para este proceso. Búscalo por su referencia.</p>'}</article>`;
}
function alertas() {
  return `<header><h1>Alertas</h1><p class="sub">Cada alerta describe un tipo de proceso que te interesa.</p></header>
  <ul class="alertas">${E.alertas.map((a) => {
    const n = E.procesos.filter((p) => mejorCoincidencia(p, [a])).length;
    return `<li><a href="#alerta/${esc(a.id)}"><h3>${esc(a.nombre)}</h3><p>${esc([...a.areas.map((x) => AREAS.find((y) => y.id === x)?.nombre).filter(Boolean), ...a.palabras.map((x) => `“${x}”`)].join(' · '))}</p><p class="sub">${a.activa ? `${n} procesos abiertos` : 'En pausa'}</p>${consejos(a).length ? '<p class="frescura atraso">Esta alerta se puede mejorar. Tócala para ver cómo.</p>' : ''}</a></li>`; }).join('')}</ul>
  <a class="boton ancho" href="#alerta/nueva">Nueva alerta</a>`;
}
const enLista = (t) => [...new Set(String(t).split(/[,\n]/).map((x) => x.trim().slice(0, 60)).filter((x) => normalizar(x)))].slice(0, 40);
function leerAlerta(f) {
  const d = new FormData(f), num = (k) => { const n = Number(String(d.get(k)).replace(/\D/g, '')); return n > 0 ? n : null; };
  const areas = d.getAll('areas'), palabras = enLista(d.get('palabras'));
  return { nombre: d.get('nombre').trim() || AREAS.find((a) => a.id === areas[0])?.nombre || palabras[0] || '', areas, palabras, excluir: enLista(d.get('excluir')), departamentos: d.getAll('departamentos'), valor_min: num('valor_min'), valor_max: num('valor_max'), nivel: d.get('nivel'), activa: d.has('activa') };
}
function editorAlerta(id) {
  const a = E.alertas.find((x) => x.id === id) ?? { nombre: '', areas: [], palabras: [], excluir: [], departamentos: [], nivel: 'equilibrado', activa: true };
  const casillas = (n, xs, sel) => xs.map(([k, t]) => `<label class="chip"><input type="checkbox" name="${n}" value="${esc(k)}" ${sel.includes(k) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('');
  const nivel = (k, t, x) => `<label class="nivel"><input type="radio" name="nivel" value="${k}" ${a.nivel === k ? 'checked' : ''}><span><b>${t}</b>${x}</span></label>`;
  const miles = (n) => (n ? new Intl.NumberFormat('es-CO').format(n) : '');
  return `<form id="alerta" data-id="${esc(a.id ?? '')}"><button type="button" class="volver" data-accion="volver">← Volver</button><h1>${a.id ? 'Editar alerta' : 'Nueva alerta'}</h1>
  <fieldset><legend>Áreas</legend><div class="chips">${casillas('areas', AREAS.map((x) => [x.id, x.nombre]), a.areas)}</div></fieldset>
  <label class="campo">Palabras que buscas<textarea name="palabras" rows="2" placeholder="modelado BIM, cubierta, escenario deportivo">${esc(a.palabras.join(', '))}</textarea><small>Opcional. Sepáralas con comas y usa frases concretas; las áreas ya incluyen sus palabras más comunes.</small></label>
  <label class="campo">Palabras que descartan<textarea name="excluir" rows="2" placeholder="Opcional">${esc(a.excluir.join(', '))}</textarea><small>Escribe aquí solo lo que NO quieres ver. Si un proceso contiene alguna, se oculta.</small></label>
  <fieldset><legend>Qué tan exigente</legend>${nivel('estricto', 'Estricto', 'Solo coincidencias muy claras')}${nivel('equilibrado', 'Equilibrado', 'Recomendado para empezar')}${nivel('amplio', 'Amplio', 'Incluye las que solo coinciden por código')}</fieldset>
  <details ${a.departamentos.length ? 'open' : ''}><summary>Departamentos: ${a.departamentos.length || 'todos'}</summary><div class="chips">${casillas('departamentos', DEPARTAMENTOS.map((d) => [d, d]), a.departamentos)}</div></details>
  <div class="dos"><label class="campo">Valor mínimo (COP)<input name="valor_min" inputmode="numeric" value="${miles(a.valor_min)}"></label><label class="campo">Valor máximo (COP)<input name="valor_max" inputmode="numeric" value="${miles(a.valor_max)}"></label></div>
  <label class="campo">Nombre de la alerta<input name="nombre" maxlength="80" value="${esc(a.nombre)}" placeholder="Opcional"></label>
  <label class="interruptor"><input type="checkbox" name="activa" ${a.activa ? 'checked' : ''}> Alerta activa</label>
  <div id="consejos" role="status"></div>
  <div class="pie"><output id="conteo"></output><button class="boton">Guardar alerta</button></div>
  ${a.id ? '<button type="button" class="enlace peligro" data-accion="borrar-alerta">Eliminar alerta</button>' : ''}</form>`;
}
function contar() {
  const f = $('#alerta'); if (!f) return;
  const a = leerAlerta(f), cs = consejos(a).map((c) => `<p class="frescura atraso">${esc(c)}</p>`).join('');
  if ($('#consejos').innerHTML !== cs) $('#consejos').innerHTML = cs;
  $('#conteo').textContent = a.areas.length || a.palabras.length ? `${E.procesos.filter((p) => mejorCoincidencia(p, [{ ...a, activa: true }])).length} abiertos hoy` : 'Elige un área o palabra';
}

const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let instalador = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); instalador = e; if (location.hash === '#cuenta') pintar(); });

async function suscripcion() { const r = await navigator.serviceWorker?.getRegistration(); return r?.pushManager?.getSubscription() ?? null; }
async function cuenta() {
  const permite = 'Notification' in window && 'serviceWorker' in navigator;
  const activa = db.modo === 'nube' && permite && Notification.permission === 'granted' && !!(await suscripcion());
  let avisos;
  if (!permite) avisos = esIOS && !instalada() ? '<p>En iPhone los avisos funcionan después de instalar la app.</p>' : '<p>Este navegador no admite avisos.</p>';
  else if (Notification.permission === 'denied') avisos = '<p>Los avisos están bloqueados. Actívalos en los ajustes de tu navegador para este sitio.</p>';
  else if (db.modo === 'prueba') avisos = '<p>En modo prueba puedes ver cómo luce un aviso. Los automáticos se activan al conectar las cuentas.</p><button class="boton suave" data-accion="probar-aviso">Ver un aviso de ejemplo</button>';
  else avisos = activa ? '<p>Este dispositivo recibe avisos.</p><button class="boton suave" data-accion="desactivar-avisos">Desactivar en este dispositivo</button>' : '<p>Recibe un aviso aunque la app esté cerrada.</p><button class="boton" data-accion="activar-avisos">Activar avisos</button>';
  const instalar = instalada() ? '<p>Ya está instalada.</p>' : instalador ? '<button class="boton suave" data-accion="instalar">Instalar en este dispositivo</button>'
    : esIOS ? '<p>En Safari toca Compartir y luego “Agregar a inicio”.</p>' : '<p>Abre el menú del navegador y elige “Instalar aplicación” o “Agregar a la pantalla principal”.</p>';
  let admin = '';
  if (yo.rol === 'admin') {
    const us = await db.usuarios();
    admin = `<section><h2>Usuarios (${us.length})</h2><ul class="usuarios">${us.map((u) => `<li><div><b>${esc(u.nombre || u.correo)}</b><small>${esc(u.correo)} · ${u.rol === 'admin' ? 'Administrador' : 'Usuario'}${u.activo ? '' : ' · Desactivado'}</small></div>${u.id === yo.id ? '<small>Tú</small>' : `<span><button class="enlace" data-accion="usuario" data-id="${esc(u.id)}" data-activo="${!u.activo}" data-rol="${u.rol}">${u.activo ? 'Desactivar' : 'Activar'}</button><button class="enlace" data-accion="usuario" data-id="${esc(u.id)}" data-activo="${u.activo}" data-rol="${u.rol === 'admin' ? 'usuario' : 'admin'}">${u.rol === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button></span>`}</li>`).join('')}</ul></section>`;
  }
  return `<header><h1>Cuenta</h1><p class="sub">${db.modo === 'nube' ? esc(yo.correo) : 'Modo prueba: tus alertas se guardan solo en este navegador.'}</p></header>
  <section><h2>Avisos</h2>${avisos}</section><section><h2>Instalar en el teléfono</h2>${instalar}</section>${admin}
  <section><h2>Sobre los datos</h2>${frescura()}<p>La información viene de los datos abiertos de Colombia Compra Eficiente. Esta app no es oficial: confirma siempre fechas y documentos en SECOP II.</p></section>
  ${db.modo === 'nube' ? '<button class="boton suave" data-accion="salir">Cerrar sesión</button>' : ''}`;
}
function acceso(modo = 'entrar') {
  const T = { entrar: ['Entrar', 'Entrar'], registrar: ['Crear cuenta', 'Crear cuenta'], recuperar: ['Recuperar contraseña', 'Enviar enlace'], clave: ['Nueva contraseña', 'Guardar contraseña'] }[modo];
  const ir = (m, t) => `<button type="button" class="enlace" data-accion="acceso" data-modo="${m}">${t}</button>`;
  app.innerHTML = `<main class="acceso"><p class="marca">Radar de Procesos</p><h1>${T[0]}</h1><form id="acceso" data-modo="${modo}">
    ${modo === 'registrar' ? '<label class="campo">Nombre<input name="nombre" autocomplete="name" required maxlength="120"></label>' : ''}
    ${modo !== 'clave' ? '<label class="campo">Correo<input type="email" name="correo" autocomplete="email" required></label>' : ''}
    ${modo !== 'recuperar' ? `<label class="campo">Contraseña<input type="password" name="clave" minlength="8" required autocomplete="${modo === 'entrar' ? 'current-password' : 'new-password'}"></label>` : ''}
    <p id="error" role="alert"></p><button class="boton ancho">${T[1]}</button></form>
    <p>${modo === 'entrar' ? ir('registrar', 'Crear cuenta') + ir('recuperar', 'Olvidé mi contraseña') : modo === 'clave' ? '' : ir('entrar', 'Ya tengo cuenta')}</p></main>`;
}

// ---------- Navegación ----------
const MENU = [['inicio', 'Para ti'], ['explorar', 'Explorar'], ['guardados', 'Guardados'], ['alertas', 'Alertas'], ['cuenta', 'Cuenta']];
let turno = 0;
async function pintar() {
  if (!yo) return;
  const mio = ++turno;
  const [ruta, id] = (location.hash.slice(1) || 'inicio').split('/').map(decodeURIComponent);
  let html;
  if (!E.listo) html = '<p class="cargando">Consultando procesos abiertos…</p>';
  else try {
    html = ruta === 'proceso' ? proceso(id) : ruta === 'alerta' ? editorAlerta(id) : await ({ explorar, guardados, alertas, cuenta }[ruta] ?? inicio)();
  } catch (e) { html = vacio('Algo falló', esc(errorLegible(e))); }
  if (mio !== turno) return;
  const activa = { alerta: 'alertas', proceso: 'inicio' }[ruta] ?? ruta;
  app.innerHTML = `<nav aria-label="Principal"><span class="marca">Radar</span>${MENU.map(([r, t]) => `<a href="#${r}" ${activa === r ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav><main>${html}</main>`;
  contar();
}
window.addEventListener('hashchange', () => { pintar(); scrollTo(0, 0); });
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.ir) { location.hash = e.data.ir; cargar().then(pintar); } });

const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const acciones = {
  volver: () => (history.length > 1 ? history.back() : (location.hash = '#inicio')),
  reintentar: async () => { E.listo = false; pintar(); await cargar(); pintar(); },
  mas: () => { filtro.cuantos += 40; $('#resultados').innerHTML = resultados(); },
  copiar: async (b) => { await navigator.clipboard.writeText(b.dataset.ref); avisar('Referencia copiada'); },
  marcar: async (b) => {
    const { id, estado } = b.dataset;
    await db.marcar(id, estado || null);
    if (estado) E.marcas.set(id, estado); else E.marcas.delete(id);
    avisar(estado === 'guardado' ? 'Guardado' : estado === 'descartado' ? 'No volverá a aparecer en “Para ti”' : 'Listo');
    pintar();
  },
  'borrar-alerta': async () => { if (!confirm('¿Eliminar esta alerta?')) return; await db.borrarAlerta($('#alerta').dataset.id); await recargarAlertas(); location.hash = '#alertas'; },
  acceso: (b) => acceso(b.dataset.modo),
  instalar: async () => { await instalador.prompt(); instalador = null; pintar(); },
  'probar-aviso': async () => {
    if ((await Notification.requestPermission()) !== 'granted') return pintar();
    const r = await navigator.serviceWorker.ready, p = E.procesos.find((x) => E.coinciden.has(x.id));
    await r.showNotification('Proceso que te puede interesar', { body: p ? `${oracion(p.titulo)} · ${p.entidad}` : 'Así se verá un aviso cuando aparezca un proceso para ti.', icon: 'icono-192.png', data: { url: p ? `./#proceso/${encodeURIComponent(p.id)}` : './' } });
  },
  'activar-avisos': async () => {
    if ((await Notification.requestPermission()) !== 'granted') return pintar();
    const r = await navigator.serviceWorker.ready;
    await db.registrarDispositivo(await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(CONFIG.vapidPublica) }));
    avisar('Avisos activados'); pintar();
  },
  'desactivar-avisos': async () => { const s = await suscripcion(); if (s) { await db.quitarDispositivo(s.endpoint); await s.unsubscribe(); } pintar(); },
  usuario: async (b) => { await db.cambiarUsuario(b.dataset.id, b.dataset.activo === 'true', b.dataset.rol); pintar(); },
  salir: async () => { const s = await suscripcion(); if (s) { await db.quitarDispositivo(s.endpoint); await s.unsubscribe(); } await db.salir(); location.hash = ''; location.reload(); },
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-accion]'); if (!b) return;
  b.disabled = true;
  try { await acciones[b.dataset.accion](b); } catch (x) { avisar(errorLegible(x)); } finally { b.disabled = false; }
});
let relojFiltro;
document.addEventListener('input', (e) => {
  if (e.target.form?.id === 'filtros') { clearTimeout(relojFiltro); relojFiltro = setTimeout(() => { if (!$('#filtros')) return; Object.assign(filtro, Object.fromEntries(new FormData($('#filtros'))), { cuantos: 40 }); $('#resultados').innerHTML = resultados(); }, 200); }
  if (e.target.form?.id === 'alerta') contar();
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, boton = $('button.boton', f);
  if (boton) boton.disabled = true;
  try {
    if (f.id === 'alerta') {
      const a = leerAlerta(f);
      if (!a.areas.length && !a.palabras.length) return avisar('Elige al menos un área o escribe una palabra.');
      if (a.valor_min && a.valor_max && a.valor_min > a.valor_max) return avisar('El valor mínimo es mayor que el máximo.');
      await db.guardarAlerta({ ...a, ...(f.dataset.id && { id: f.dataset.id }) });
      await recargarAlertas(); avisar('Alerta guardada'); location.hash = '#inicio';
    }
    if (f.id === 'acceso') {
      const d = Object.fromEntries(new FormData(f)), modo = f.dataset.modo;
      if (modo === 'recuperar') { await db.recuperar(d.correo); $('#error').textContent = 'Si la cuenta existe, recibirás un enlace en tu correo.'; return; }
      if (modo === 'clave') await db.cambiarClave(d.clave);
      if (modo === 'entrar') await db.entrar(d.correo, d.clave);
      if (modo === 'registrar') { const r = await db.registrar(d.correo, d.clave, d.nombre.trim()); if (!r.session) { $('#error').textContent = 'Revisa tu correo y abre el enlace para activar la cuenta.'; return; } }
      await arrancar();
    }
  } catch (x) { if (f.id === 'acceso') $('#error').textContent = errorLegible(x); else avisar(errorLegible(x)); } finally { if (boton) boton.disabled = false; }
});

async function arrancar() {
  yo = await db.usuario();
  if (!yo) return acceso();
  if (!yo.activo) { yo = null; app.innerHTML = `<main class="acceso">${vacio('Cuenta desactivada', 'Habla con quien administra la aplicación.', '<button class="boton suave" data-accion="salir">Cerrar sesión</button>')}</main>`; return; }
  pintar(); await cargar(); pintar();
}
try {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  db = await crearAlmacen();
  db.alRecuperar?.(() => { yo = null; acceso('clave'); });
  await arrancar();
} catch (e) { app.innerHTML = `<main class="acceso">${vacio('No se pudo abrir la aplicación', esc(errorLegible(e)))}</main>`; }
