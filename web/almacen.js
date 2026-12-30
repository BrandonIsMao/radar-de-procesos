// Dos almacenes con la misma interfaz: el navegador (prueba) y Supabase (cuentas reales).
import { CONFIG } from './config.js';
import { descargarAbiertos, datosHasta, ahoraColombia } from './secop.js';

const leer = (k, x) => { try { return JSON.parse(localStorage.getItem(k)) ?? x; } catch { return x; } };
const escribir = (k, v) => localStorage.setItem(k, JSON.stringify(v));

function almacenLocal() {
  return {
    modo: 'prueba',
    usuario: async () => ({ id: 'local', correo: '', nombre: '', rol: 'usuario', activo: true }),
    procesos: async () => {
      const [procesos, hasta] = await Promise.all([descargarAbiertos(), datosHasta()]);
      return { procesos, hasta };
    },
    alertas: async () => leer('alertas', []),
    guardarAlerta: async (a) => {
      const xs = leer('alertas', []);
      const b = { ...a, id: a.id ?? crypto.randomUUID() };
      escribir('alertas', a.id ? xs.map((x) => (x.id === a.id ? b : x)) : [...xs, b]);
    },
    borrarAlerta: async (id) => escribir('alertas', leer('alertas', []).filter((x) => x.id !== id)),
    marcas: async () => new Map(Object.entries(leer('marcas', {}))),
    marcar: async (id, estado) => { const m = leer('marcas', {}); if (estado) m[id] = estado; else delete m[id]; escribir('marcas', m); },
  };
}

async function almacenNube() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm');
  const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
  const ok = async (consulta) => { const { data, error } = await consulta; if (error) throw error; return data; };
  const volver = () => location.origin + location.pathname;
  return {
    modo: 'nube',
    usuario: async () => {
      const { data } = await sb.auth.getSession();
      return data.session ? ok(sb.from('perfiles').select('*').eq('id', data.session.user.id).single()) : null;
    },
    alRecuperar: (fn) => sb.auth.onAuthStateChange((evento) => { if (evento === 'PASSWORD_RECOVERY') setTimeout(fn, 0); }),
    entrar: (email, password) => ok(sb.auth.signInWithPassword({ email, password })),
    registrar: (email, password, nombre) => ok(sb.auth.signUp({ email, password, options: { data: { nombre }, emailRedirectTo: volver() } })),
    recuperar: (email) => ok(sb.auth.resetPasswordForEmail(email, { redirectTo: volver() })),
    cambiarClave: (password) => ok(sb.auth.updateUser({ password })),
    salir: () => sb.auth.signOut(),
    procesos: async () => {
      const procesos = [];
      for (let i = 0; ; i += 1000) {
        const xs = await ok(sb.from('procesos').select('*').eq('abierto', true).gt('cierre', ahoraColombia()).order('id').range(i, i + 999));
        procesos.push(...xs);
        if (xs.length < 1000) break;
      }
      const e = await ok(sb.from('estado_sistema').select('*').maybeSingle());
      return { procesos, hasta: e?.datos_hasta ?? null };
    },
    alertas: () => ok(sb.from('alertas').select('*').order('creada')),
    guardarAlerta: ({ id, nombre, areas, palabras, excluir, departamentos, valor_min, valor_max, nivel, activa }) => {
      const a = { nombre, areas, palabras, excluir, departamentos, valor_min, valor_max, nivel, activa };
      return ok(id ? sb.from('alertas').update(a).eq('id', id) : sb.from('alertas').insert(a));
    },
    borrarAlerta: (id) => ok(sb.from('alertas').delete().eq('id', id)),
    marcas: async () => new Map((await ok(sb.from('marcas').select('proceso,estado'))).map((m) => [m.proceso, m.estado])),
    marcar: (proceso, estado) => ok(estado ? sb.from('marcas').upsert({ proceso, estado }) : sb.from('marcas').delete().eq('proceso', proceso)),
    registrarDispositivo: (s) => { const j = s.toJSON(); return ok(sb.rpc('registrar_dispositivo', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth })); },
    quitarDispositivo: (endpoint) => ok(sb.from('dispositivos').delete().eq('endpoint', endpoint)),
    usuarios: () => ok(sb.from('perfiles').select('*').order('creado')),
    cambiarUsuario: (p_id, p_activo, p_rol) => ok(sb.rpc('cambiar_usuario', { p_id, p_activo, p_rol })),
  };
}

export const crearAlmacen = () => (CONFIG.supabaseUrl && CONFIG.supabaseKey ? almacenNube() : almacenLocal());
