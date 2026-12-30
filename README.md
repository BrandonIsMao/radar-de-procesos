# Radar de Procesos

Web app instalable que avisa cuando SECOP II publica un proceso que encaja con lo que cada usuario busca.

## Cómo funciona

1. GitHub Actions ejecuta `worker/` cinco veces al día y lee los datos abiertos de SECOP II (datos.gov.co, conjunto `p6dx-8zbt`).
2. Guarda los procesos abiertos y competitivos en Supabase y los cruza con las alertas de cada usuario.
3. Envía una notificación al teléfono, una vez por proceso y otra si cambia de fase.

`web/motor.js` decide qué encaja y `web/catalogo.js` define las áreas: son los dos archivos para afinar resultados.

## Límites conocidos

- **Retraso de la fuente.** Los datos abiertos no son en tiempo real. El 30 de diciembre de 2026 llegaban hasta el 23. La app muestra siempre hasta qué fecha hay datos. SECOP II bloquea la consulta automática directa de su portal.
- Un proceso de mínima cuantía suele durar unos 4 días abierto: con ese retraso puede cerrarse antes de aparecer.
- La clasificación usa texto y códigos; puede haber falsos positivos u omisiones.

## Probar en el computador

```
npm install
npm run dev      # http://localhost:4173, modo prueba, sin cuentas
npm test
```

## Publicar gratis

Necesitas una cuenta en GitHub y otra en Supabase.

1. **Supabase**: crea un proyecto, abre SQL Editor, pega `supabase/schema.sql` y ejecútalo.
2. **Llaves de avisos**: ejecuta `npm run llaves`. Da una llave pública y una privada.
3. **`web/config.js`**: escribe la URL del proyecto, la clave pública (`publishable` o `anon`) y la llave pública de avisos. Nunca la clave `secret`/`service_role`.
4. **GitHub**: sube el proyecto a un repositorio público (Pages es gratis en repositorios públicos). En Settings > Pages elige "GitHub Actions".
5. **Secretos** en Settings > Secrets and variables > Actions:
   - `DATABASE_URL`: en Supabase, Connect > Session pooler, quitando `:[YOUR-DATABASE-PASSWORD]`
   - `DATABASE_PASSWORD`: la contraseña de la base
   - `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`
   - `APP_URL`: la dirección https de tu web
   - `DATABASE_CA` (recomendado): el certificado de Supabase en Database > Settings > SSL, para verificar la conexión
6. **Supabase > Authentication > URL Configuration**: pon la dirección de tu web como Site URL.
7. Regístrate **antes de compartir la dirección**: la primera cuenta queda como administradora.
8. En Settings > Secrets and variables > Actions > Variables crea `AVISOS_ACTIVOS` con el valor `true`. Luego, en Actions, ejecuta "Revisar SECOP y avisar" a mano la primera vez.

El correo incluido en Supabase es solo para pruebas y tiene límites. Para confirmar cuentas y recuperar contraseñas de otras personas hace falta configurar un servicio SMTP (los hay con plan gratuito).

GitHub puede pausar las tareas programadas de un repositorio público tras 60 días sin cambios; se reactivan desde Actions. Supabase pausa los proyectos gratuitos tras una semana sin actividad; las revisiones diarias deberían evitarlo.
