// Envío real de notificaciones push (cifradas para cada dispositivo).
import * as webpush from 'web-push';

const suscripcion = (d) => ({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } });
const opciones = (env) => ({ TTL: 86400, timeout: 15000, vapidDetails: { subject: env.APP_URL, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY } });

export const prepararEnvio = (env, d, m) => webpush.generateRequestDetails(suscripcion(d), JSON.stringify(m), opciones(env));
export const crearEnvio = (env) => (d, m) => webpush.sendNotification(suscripcion(d), JSON.stringify(m), opciones(env));
