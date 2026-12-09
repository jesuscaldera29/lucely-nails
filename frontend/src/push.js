import { api } from './api.js';

const DEVICE_TOKEN_KEY = 'lucely_push_token';
const PUSH_STATUS_KEY = 'lucely_push_status';

let listenersBound = false;

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isNativeAndroid() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform() &&
      window.Capacitor.Plugins?.PushNotifications
  );
}

// Canales Android dedicados (inspirado en Leoko Barber)
async function createAndroidChannels(PushNotifications) {
  if (typeof PushNotifications.createChannel !== 'function') return;

  const channels = [
    {
      id: 'lucely_appointments',
      name: 'Citas y Turnos',
      description: 'Confirmaciones, recordatorios y cambios en tu cita',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#C5A059',
    },
    {
      id: 'lucely_rewards',
      name: 'Club Lucely y Premios',
      description: 'Puntos acumulados y servicios de cortesía',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#E7C9C7',
    },
    {
      id: 'lucely_promos',
      name: 'Promociones Lucely Nails',
      description: 'Ofertas exclusivas y nuevos diseños',
      importance: 3,
      visibility: 1,
      vibration: true,
    },
    {
      id: 'lucely_general',
      name: 'Avisos Generales',
      description: 'Notificaciones generales de Lucely Nails',
      importance: 4,
      visibility: 1,
      vibration: true,
    },
  ];

  for (const ch of channels) {
    try {
      await PushNotifications.createChannel(ch);
    } catch {
      // Ignorar si la plataforma no soporta canales
    }
  }
}

function handleDeepLink(targetScreen) {
  if (!targetScreen) return;
  const clean = String(targetScreen).trim();
  if (/^https?:\/\//i.test(clean)) {
    window.location.href = clean;
    return;
  }
  if (clean.startsWith('#')) {
    window.location.hash = clean;
    const targetEl = document.querySelector(clean);
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth' });
  } else {
    window.location.href = clean;
  }
}

export async function initNativeAndroidPush({ phone = null, userRole = 'client', onForegroundMessage } = {}) {
  if (!isNativeAndroid()) return { ok: false, reason: 'not_native' };

  const PushNotifications = window.Capacitor.Plugins.PushNotifications;
  const LocalNotifications = window.Capacitor.Plugins.LocalNotifications || null;

  await createAndroidChannels(PushNotifications);

  if (!listenersBound) {
    listenersBound = true;

    PushNotifications.addListener('registration', async (tokenObj) => {
      if (!tokenObj?.value) return;
      localStorage.setItem(DEVICE_TOKEN_KEY, tokenObj.value);
      localStorage.setItem(PUSH_STATUS_KEY, 'granted');
      try {
        await api.registerDeviceToken({
          token: tokenObj.value,
          phone,
          userRole,
          platform: window.Capacitor?.getPlatform?.() || 'android',
          deviceModel: navigator.userAgent?.slice(0, 120) || 'Android',
        });
      } catch {
        // Silencioso si no hay red temporalmente
      }
    });

    PushNotifications.addListener('registrationError', () => {
      localStorage.setItem(PUSH_STATUS_KEY, 'error');
    });

    PushNotifications.addListener('pushNotificationReceived', async (notification) => {
      const title = notification?.title || 'Lucely Nails';
      const body = notification?.body || '';
      const data = notification?.data || {};
      const channelId = data.channel_id || 'lucely_general';

      if (LocalNotifications && typeof LocalNotifications.schedule === 'function') {
        try {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: Math.floor(Date.now() % 2147483647),
                title,
                body,
                channelId,
                smallIcon: 'ic_stat_lucely',
                iconColor: '#C5A059',
                extra: data,
              },
            ],
          });
        } catch {
          if (onForegroundMessage) onForegroundMessage(`${title}${body ? ': ' + body : ''}`);
        }
      } else if (onForegroundMessage) {
        onForegroundMessage(`${title}${body ? ': ' + body : ''}`);
      }
    });

    if (LocalNotifications && typeof LocalNotifications.addListener === 'function') {
      LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const data = action?.notification?.extra || {};
        if (data.target_screen) handleDeepLink(data.target_screen);
      });
    }

    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action?.notification?.data || {};
      if (data.target_screen) handleDeepLink(data.target_screen);
    });
  }

  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
    perm = await PushNotifications.requestPermissions();
  }
  if (perm.receive !== 'granted') {
    localStorage.setItem(PUSH_STATUS_KEY, 'denied');
    return { ok: false, reason: 'denied' };
  }

  await PushNotifications.register();
  return { ok: true, platform: 'android' };
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function subscribeToCloudPush(vapidPublicKey, { clientPhone, bookingCode } = {}) {
  if (isNativeAndroid()) {
    const res = await initNativeAndroidPush({ phone: clientPhone });
    if (!res.ok) throw new Error('Permiso de notificaciones Android denegado.');
    return true;
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Tu navegador no soporta notificaciones push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permiso de notificaciones denegado.');
  }

  if (!vapidPublicKey) {
    throw new Error('Las notificaciones cloud aún no tienen llave VAPID configurada en el servidor.');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  await api.subscribePush({
    subscription: subscription.toJSON(),
    clientPhone,
    bookingCode,
  });

  return true;
}
