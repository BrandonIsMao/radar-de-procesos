// La contraseña va en su propio secreto para no tener que codificarla dentro de la dirección.
export function configurarConexion(env) {
  const url = new URL(env.DATABASE_URL);
  if (env.DATABASE_PASSWORD) url.password = encodeURIComponent(env.DATABASE_PASSWORD.trim());
  return { connectionString: url.href, connectionTimeoutMillis: 20000, ssl: env.DATABASE_CA ? { ca: env.DATABASE_CA } : { rejectUnauthorized: false } };
}
