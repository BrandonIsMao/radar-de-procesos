// Lectura de los datos abiertos oficiales de SECOP II (datos.gov.co, conjunto p6dx-8zbt).
const URL_DATOS = 'https://www.datos.gov.co/resource/p6dx-8zbt.json';
export const BUSCADOR_PUBLICO = 'https://community.secop.gov.co/Public/Tendering/ContractNoticeManagement/Index?currentLanguage=es-CO&Page=login&Country=CO&SkinName=CCE';

// Fuera lo que no admite competencia: contratación directa y régimen especial sin ofertas.
const SIN_COMPETENCIA = ['Contratación directa', 'Contratación régimen especial', 'No Definido', 'Subasta de prueba', 'Enajenación de bienes con subasta', 'Enajenación de bienes con sobre cerrado'];
const ESTADOS_VIVOS = ['Publicado', 'Borrador', 'En aprobación', 'Aprobado', 'Evaluación', 'Abierto'];
const CAMPOS = ['id_del_portafolio', 'id_del_proceso', 'referencia_del_proceso', 'nombre_del_procedimiento', 'descripci_n_del_procedimiento', 'entidad', 'departamento_entidad', 'ciudad_entidad', 'fase', 'estado_del_procedimiento', 'modalidad_de_contratacion', 'tipo_de_contrato', 'precio_base', 'fecha_de_publicacion_del', 'fecha_de_recepcion_de', 'codigo_principal_de_categoria', 'categorias_adicionales', 'urlproceso'];

const lista = (xs) => xs.map((x) => `'${x}'`).join(',');
// Las fechas de SECOP vienen en hora de Colombia (UTC-5, sin horario de verano).
export const ahoraColombia = (d = new Date()) => new Date(d.getTime() - 5 * 3600e3).toISOString().slice(0, 19);

const limpio = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const codigo = (c) => String(c ?? '').trim().replace(/^V1\.?/, '');

export function faseLegible(fase, estado) {
  if (/observaci/i.test(fase ?? '')) return 'observaciones';
  if (/manifestaci/i.test(fase ?? '')) return 'manifestacion';
  if (['Borrador', 'En aprobación', 'Aprobado'].includes(estado)) return 'borrador';
  return 'ofertas';
}
const ORDEN_FASE = { borrador: 0, observaciones: 1, manifestacion: 2, ofertas: 3 };

export function convertir(r) {
  const url = r.urlproceso?.url ?? '';
  return {
    id: r.id_del_portafolio ?? r.id_del_proceso,
    referencia: limpio(r.referencia_del_proceso).replace(/\s*\([^()]*(oferta|observaciones|inter[eé]s)[^]*$/i, ''),
    titulo: limpio(r.nombre_del_procedimiento).replace(/\s*\((presentaci|manifestaci|fase de)[^]*$/i, ''),
    descripcion: limpio(r.descripci_n_del_procedimiento),
    entidad: limpio(r.entidad),
    departamento: r.departamento_entidad ?? 'No Definido',
    ciudad: r.ciudad_entidad ?? '',
    fase: faseLegible(r.fase, r.estado_del_procedimiento),
    modalidad: r.modalidad_de_contratacion ?? '',
    tipo: r.tipo_de_contrato ?? '',
    valor: Number(r.precio_base) || 0,
    publicado: r.fecha_de_publicacion_del?.slice(0, 19) ?? null,
    cierre: r.fecha_de_recepcion_de?.slice(0, 19) ?? null,
    codigo: codigo(r.codigo_principal_de_categoria),
    codigos: (r.categorias_adicionales ?? '').split(',').map(codigo).filter((c) => /^\d{6,}$/.test(c)),
    // Los borradores apuntan a la página de inicio de sesión: ese enlace no sirve.
    url: url.startsWith('https://community.secop.gov.co/Public/') ? url : null,
  };
}

// Un proceso aparece una vez por fase; se conserva la más avanzada y reciente.
export function unificar(procesos) {
  const m = new Map();
  for (const p of procesos) {
    const q = m.get(p.id);
    const gana = !q || ORDEN_FASE[p.fase] > ORDEN_FASE[q.fase] || (p.fase === q.fase && (p.publicado ?? '') > (q.publicado ?? ''));
    if (gana) m.set(p.id, p);
  }
  return [...m.values()];
}

async function pedir(params, fetchFn) {
  const r = await fetchFn(`${URL_DATOS}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`datos.gov.co respondió ${r.status}`);
  return r.json();
}

export async function descargarAbiertos(fetchFn = fetch) {
  const where = `fecha_de_recepcion_de > '${ahoraColombia()}' AND modalidad_de_contratacion not in(${lista(SIN_COMPETENCIA)}) AND estado_del_procedimiento in(${lista(ESTADOS_VIVOS)}) AND estado_de_apertura_del_proceso = 'Abierto' AND adjudicado = 'No'`;
  const filas = [];
  for (let offset = 0; ; offset += 1000) {
    const pagina = await pedir({ $select: CAMPOS.join(','), $where: where, $order: 'id_del_proceso', $limit: 1000, $offset: offset }, fetchFn);
    filas.push(...pagina);
    if (pagina.length < 1000) break;
  }
  return unificar(filas.map(convertir));
}

// Fecha del dato más reciente: sirve para mostrar con honestidad el retraso de la fuente.
export async function datosHasta(fetchFn = fetch) {
  const [r] = await pedir({ $select: 'max(fecha_de_publicacion_del) as m', $where: `fecha_de_publicacion_del <= '${ahoraColombia()}'` }, fetchFn);
  return r?.m?.slice(0, 19) ?? null;
}
