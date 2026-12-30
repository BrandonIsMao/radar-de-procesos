// Motor de coincidencias. Lo usan igual la web y el revisor automático.
import { AREAS } from './catalogo.js';

export const NIVELES = { estricto: 75, equilibrado: 45, amplio: 25 };
const PUNTOS = { palabraTitulo: 90, palabraDescripcion: 75, terminoTitulo: 60, terminoDescripcion: 45, codigoPrincipal: 30, codigoAdicional: 10, extra: 10 };

export const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Palabra o frase completa, admitiendo plural simple: "puente" encuentra "puentes".
const contiene = (texto, termino) => {
  const t = normalizar(termino);
  return !!t && [' ', 's ', 'es '].some((fin) => texto.includes(` ${t}${fin}`));
};

// Recupera el término como está escrito en el proceso, con sus tildes.
function comoEnTexto(original, termino) {
  const palabras = original.split(/[^\p{L}\p{N}]+/u).filter(Boolean), n = termino.split(' ').length;
  for (let i = 0; i + n <= palabras.length; i++) {
    const trozo = palabras.slice(i, i + n).join(' ');
    if (contiene(` ${normalizar(trozo)} `, termino)) return trozo.toLowerCase();
  }
  return termino;
}

const areaPorId = new Map(AREAS.map((a) => [a.id, a]));

export function prepararProceso(p) {
  return { titulo: ` ${normalizar(p.titulo)} `, descripcion: ` ${normalizar(p.descripcion)} `, inicio: ` ${normalizar(p.descripcion).slice(0, 90)} `, original: `${p.titulo} ${p.descripcion}`, codigo: p.codigo ?? '', adicionales: p.codigos ?? [] };
}

export function puntuarArea(area, txt) {
  // Solo el arranque de la descripción: una obra puede mencionar a su interventoría más adelante.
  if (area.noSi?.some((t) => contiene(txt.titulo, t) || contiene(txt.inicio, t))) return null;
  const enTitulo = area.terminos.filter((t) => contiene(txt.titulo, t));
  const enDescripcion = area.terminos.filter((t) => !enTitulo.includes(t) && contiene(txt.descripcion, t));
  const principal = area.unspsc.some((c) => txt.codigo.startsWith(c));
  const adicional = !principal && txt.adicionales.some((x) => area.unspsc.some((c) => x.startsWith(c)));
  let puntos = enTitulo.length ? PUNTOS.terminoTitulo : enDescripcion.length ? PUNTOS.terminoDescripcion : 0;
  if (enTitulo.length + enDescripcion.length > 1) puntos += PUNTOS.extra;
  if (principal) puntos += PUNTOS.codigoPrincipal;
  if (adicional) puntos += PUNTOS.codigoAdicional;
  if (!puntos) return null;
  const termino = enTitulo[0] ?? enDescripcion[0];
  return { puntos, motivo: termino ? `${area.nombre}: “${comoEnTexto(txt.original, termino)}”` : `${area.nombre}: por su código UNSPSC` };
}

// Devuelve { puntaje, motivos } o null si el proceso no interesa a esta alerta.
export function evaluar(p, alerta, txt = prepararProceso(p)) {
  if (alerta.activa === false) return null;
  if (alerta.departamentos?.length && !alerta.departamentos.includes(p.departamento)) return null;
  // Un valor 0 significa "sin publicar": no se descarta por presupuesto.
  if (p.valor > 0) {
    if (alerta.valor_min && p.valor < alerta.valor_min) return null;
    if (alerta.valor_max && p.valor > alerta.valor_max) return null;
  }
  if (alerta.excluir?.some((t) => contiene(txt.titulo, t) || contiene(txt.descripcion, t))) return null;

  const hallazgos = [];
  for (const t of alerta.palabras ?? []) {
    if (contiene(txt.titulo, t)) hallazgos.push({ puntos: PUNTOS.palabraTitulo, motivo: `Tu palabra “${t}”` });
    else if (contiene(txt.descripcion, t)) hallazgos.push({ puntos: PUNTOS.palabraDescripcion, motivo: `Tu palabra “${t}”` });
  }
  for (const id of alerta.areas ?? []) {
    const h = areaPorId.has(id) && puntuarArea(areaPorId.get(id), txt);
    if (h) hallazgos.push(h);
  }
  if (!hallazgos.length) return null;
  hallazgos.sort((a, b) => b.puntos - a.puntos);
  const puntaje = Math.min(100, hallazgos[0].puntos + (hallazgos.length - 1) * PUNTOS.extra);
  if (puntaje < (NIVELES[alerta.nivel] ?? NIVELES.equilibrado)) return null;
  return { puntaje, motivos: hallazgos.slice(0, 3).map((h) => h.motivo) };
}

export function mejorCoincidencia(p, alertas) {
  const txt = prepararProceso(p);
  let mejor = null;
  for (const a of alertas) {
    const r = evaluar(p, a, txt);
    if (r && (!mejor || r.puntaje > mejor.puntaje)) mejor = { ...r, alerta: a.nombre };
  }
  return mejor;
}
