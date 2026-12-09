import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { adminMiddleware, signJwt, verifyTurnstile } from './auth.js';
import { getAvailableSlots, minutesToTime, timeToMinutes } from './availability.js';
import { sendWebPush } from './webpush.js';

const app = new Hono();

// CORS dinámico según entorno
app.use('/api/*', async (c, next) => {
  const origin = c.env.ALLOWED_ORIGIN || '*';
  const corsMiddleware = cors({
    origin: origin === '*' ? '*' : origin.split(',').map((o) => o.trim()),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  });
  return corsMiddleware(c, next);
});

function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'LN-';
  const arr = new Uint8Array(4);
  crypto.getRandomValues(arr);
  for (let i = 0; i < 4; i++) {
    code += chars[arr[i] % chars.length];
  }
  return code;
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[^\d+]/g, '').trim();
}

// ==========================================
// RUTAS PÚBLICAS
// ==========================================

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'Lucely Nails API', timestamp: new Date().toISOString() });
});

app.get('/api/config', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(results.map((r) => [r.key, r.value]));

  return c.json({
    salon_name: settings.salon_name || c.env.SALON_NAME || 'Lucely Nails',
    salon_slogan: settings.salon_slogan || 'Uñas siempre bellas',
    turnstile_site_key: c.env.TURNSTILE_SITE_KEY || '',
    vapid_public_key: c.env.VAPID_PUBLIC_KEY || '',
    settings,
  });
});

app.get('/api/services', async (c) => {
  const category = c.req.query('category');
  let sql = 'SELECT * FROM services WHERE is_active = 1';
  const params = [];
  if (category && category !== 'Todas') {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY sort_order ASC, id ASC';
  const { results } = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json({ services: results });
});

app.get('/api/specialists', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, role, bio, avatar_url, specialties, work_days, start_hour, end_hour FROM specialists WHERE is_active = 1 ORDER BY id ASC'
  ).all();
  return c.json({
    specialists: results.map((s) => ({
      ...s,
      specialties: JSON.parse(s.specialties || '[]'),
      work_days: JSON.parse(s.work_days || '[1,2,3,4,5,6]'),
    })),
  });
});

app.get('/api/gallery', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, title, category, image_url FROM gallery_items WHERE is_active = 1 ORDER BY id DESC'
  ).all();
  return c.json({ items: results });
});

app.get('/api/availability', async (c) => {
  const date = c.req.query('date');
  const serviceId = Number(c.req.query('serviceId'));
  const specialistIdRaw = c.req.query('specialistId');
  const specialistId = specialistIdRaw ? Number(specialistIdRaw) : null;

  if (!date || !serviceId) {
    return c.json({ error: 'Se requiere date y serviceId.' }, 400);
  }

  const setting = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'slot_interval_minutes'").first();
  const intervalMinutes = setting ? Number(setting.value) : 30;

  const result = await getAvailableSlots(c.env.DB, {
    date,
    serviceId,
    specialistId,
    intervalMinutes,
  });

  if (result.error) {
    return c.json({ error: result.error }, 400);
  }
  return c.json(result);
});

app.post('/api/appointments', async (c) => {
  const body = await c.req.json();
  const {
    serviceId,
    specialistId,
    date,
    startTime,
    clientName,
    clientPhone,
    clientEmail,
    notes,
    turnstileToken,
  } = body;

  if (!serviceId || !date || !startTime || !clientName || !clientPhone) {
    return c.json({ error: 'Faltan campos obligatorios para completar tu reserva.' }, 400);
  }

  // Verificar Cloudflare Turnstile
  const remoteIp = c.req.header('CF-Connecting-IP');
  const turnstileCheck = await verifyTurnstile(turnstileToken, c.env.TURNSTILE_SECRET_KEY, remoteIp);
  if (!turnstileCheck.success) {
    return c.json({ error: turnstileCheck.error }, 403);
  }

  // Verificar disponibilidad real en tiempo de creación
  const availability = await getAvailableSlots(c.env.DB, {
    date,
    serviceId: Number(serviceId),
    specialistId: specialistId ? Number(specialistId) : null,
  });

  if (availability.error) {
    return c.json({ error: availability.error }, 400);
  }

  const matchingSlot = availability.slots.find((s) => s.start_time === startTime);
  if (!matchingSlot || matchingSlot.available_specialists.length === 0) {
    return c.json(
      { error: 'El horario seleccionado ya no está disponible. Por favor elige otro.' },
      409
    );
  }

  const chosenSpecialistId = specialistId
    ? Number(specialistId)
    : matchingSlot.available_specialists[0];

  const normalizedPhone = normalizePhone(clientPhone);
  const startMin = timeToMinutes(startTime);
  const endTime = minutesToTime(startMin + availability.service.duration_minutes);

  // Upsert clienta
  let client = await c.env.DB.prepare('SELECT * FROM clients WHERE phone = ?')
    .bind(normalizedPhone)
    .first();

  if (!client) {
    const insertClient = await c.env.DB.prepare(
      'INSERT INTO clients (name, phone, email) VALUES (?, ?, ?) RETURNING *'
    )
      .bind(clientName.trim(), normalizedPhone, clientEmail?.trim() || null)
      .first();
    client = insertClient;
  } else if (clientEmail && !client.email) {
    await c.env.DB.prepare("UPDATE clients SET email = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(clientEmail.trim(), client.id)
      .run();
  }

  const bookingCode = generateBookingCode();

  const appointment = await c.env.DB.prepare(
    `INSERT INTO appointments (
      booking_code, client_id, client_name, client_phone, client_email,
      service_id, specialist_id, appointment_date, start_time, end_time,
      total_price, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?) RETURNING *`
  )
    .bind(
      bookingCode,
      client.id,
      clientName.trim(),
      normalizedPhone,
      clientEmail?.trim() || null,
      Number(serviceId),
      chosenSpecialistId,
      date,
      startTime,
      endTime,
      availability.service.price,
      notes?.trim() || null
    )
    .first();

  const specialist = await c.env.DB.prepare('SELECT id, name, role FROM specialists WHERE id = ?')
    .bind(chosenSpecialistId)
    .first();

  return c.json(
    {
      message: '¡Cita confirmada con éxito!',
      appointment: {
        ...appointment,
        service_name: availability.service.name,
        specialist_name: specialist?.name || 'Especialista asignada',
      },
      loyalty: {
        points: client.loyalty_points,
        total_visits: client.total_visits,
      },
    },
    201
  );
});

app.get('/api/appointments/lookup', async (c) => {
  const code = (c.req.query('code') || '').trim().toUpperCase();
  const phone = normalizePhone(c.req.query('phone'));

  if (!phone) {
    return c.json({ error: 'Ingresa tu número de teléfono para consultar tus citas.' }, 400);
  }

  let sql = `
    SELECT a.*, s.name AS service_name, s.duration_minutes, sp.name AS specialist_name
    FROM appointments a
    JOIN services s ON a.service_id = s.id
    LEFT JOIN specialists sp ON a.specialist_id = sp.id
    WHERE a.client_phone = ?
  `;
  const params = [phone];

  if (code) {
    sql += ' AND a.booking_code = ?';
    params.push(code);
  }
  sql += ' ORDER BY a.appointment_date DESC, a.start_time DESC LIMIT 15';

  const { results: appointments } = await c.env.DB.prepare(sql).bind(...params).all();
  const client = await c.env.DB.prepare(
    'SELECT id, name, phone, loyalty_points, total_visits FROM clients WHERE phone = ?'
  )
    .bind(phone)
    .first();

  return c.json({ appointments, client: client || null });
});

app.post('/api/appointments/cancel', async (c) => {
  const { bookingCode, phone } = await c.req.json();
  const normalizedPhone = normalizePhone(phone);
  const code = String(bookingCode || '').trim().toUpperCase();

  if (!code || !normalizedPhone) {
    return c.json({ error: 'Código de reserva y teléfono requeridos.' }, 400);
  }

  const appt = await c.env.DB.prepare(
    'SELECT * FROM appointments WHERE booking_code = ? AND client_phone = ?'
  )
    .bind(code, normalizedPhone)
    .first();

  if (!appt) {
    return c.json({ error: 'No encontramos una cita con esos datos.' }, 404);
  }

  if (appt.status === 'cancelled' || appt.status === 'completed') {
    return c.json({ error: `La cita ya se encuentra en estado: ${appt.status}.` }, 400);
  }

  await c.env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?")
    .bind(appt.id)
    .run();

  return c.json({ message: 'Cita cancelada correctamente.' });
});

app.get('/api/loyalty', async (c) => {
  const phone = normalizePhone(c.req.query('phone'));
  if (!phone) {
    return c.json({ error: 'Número de teléfono requerido.' }, 400);
  }

  const client = await c.env.DB.prepare(
    'SELECT id, name, phone, loyalty_points, total_visits FROM clients WHERE phone = ?'
  )
    .bind(phone)
    .first();

  if (!client) {
    return c.json({ error: 'Aún no tienes visitas registradas con este número.' }, 404);
  }

  const { results: transactions } = await c.env.DB.prepare(
    'SELECT points_delta, reason, created_at FROM loyalty_transactions WHERE client_id = ? ORDER BY id DESC LIMIT 10'
  )
    .bind(client.id)
    .all();

  const thresholdRow = await c.env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'loyalty_reward_threshold'"
  ).first();
  const rewardDescRow = await c.env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'loyalty_reward_description'"
  ).first();

  return c.json({
    client,
    reward_threshold: Number(thresholdRow?.value || 50),
    reward_description: rewardDescRow?.value || 'Manicura Gel de Cortesía',
    transactions,
  });
});

// Suscripción a notificaciones Cloud Push
app.post('/api/push/subscribe', async (c) => {
  const { subscription, clientPhone, bookingCode } = await c.req.json();
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return c.json({ error: 'Suscripción Push inválida.' }, 400);
  }

  const userAgent = c.req.header('User-Agent') || '';
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (client_phone, booking_code, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       client_phone = COALESCE(excluded.client_phone, push_subscriptions.client_phone),
       booking_code = COALESCE(excluded.booking_code, push_subscriptions.booking_code)`
  )
    .bind(
      clientPhone ? normalizePhone(clientPhone) : null,
      bookingCode || null,
      subscription.endpoint,
      subscription.keys.p256dh,
      subscription.keys.auth,
      userAgent
    )
    .run();

  return c.json({ message: 'Notificaciones activadas correctamente.' });
});

// Registro de token nativo Android (Capacitor)
app.post('/api/push/register-device', async (c) => {
  const { token, phone, userRole, platform, deviceModel } = await c.req.json();
  if (!token) {
    return c.json({ error: 'Token de dispositivo requerido.' }, 400);
  }

  await c.env.DB.prepare(
    `INSERT INTO device_tokens (token, phone, user_role, platform, device_model)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET
       phone = COALESCE(excluded.phone, device_tokens.phone),
       user_role = excluded.user_role,
       platform = excluded.platform,
       device_model = excluded.device_model,
       is_active = 1,
       updated_at = datetime('now')`
  )
    .bind(
      token,
      phone ? normalizePhone(phone) : null,
      userRole || 'client',
      platform || 'android',
      deviceModel || null
    )
    .run();

  return c.json({ message: 'Dispositivo Android registrado.' });
});

// Servir imágenes almacenadas en Cloudflare R2
app.get('/api/media/:key', async (c) => {
  const key = c.req.param('key');
  if (!c.env.MEDIA_BUCKET) {
    return c.json({ error: 'R2 Bucket no configurado.' }, 500);
  }
  const object = await c.env.MEDIA_BUCKET.get(key);
  if (!object) {
    return c.notFound();
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return new Response(object.body, { headers });
});

// ==========================================
// RUTAS DE ADMINISTRACIÓN (/api/admin/*)
// ==========================================

app.post('/api/admin/login', async (c) => {
  const { password } = await c.req.json();
  const expectedPassword = c.env.ADMIN_PASSWORD;
  const jwtSecret = c.env.JWT_SECRET;

  if (!expectedPassword || !jwtSecret) {
    return c.json({ error: 'Credenciales de administración no configuradas en el servidor.' }, 500);
  }

  if (!password || password !== expectedPassword) {
    return c.json({ error: 'Contraseña incorrecta.' }, 401);
  }

  const token = await signJwt({ role: 'admin', user: 'lucely-admin' }, jwtSecret, 60 * 60 * 24);
  return c.json({ token, user: 'Administradora Lucely Nails' });
});

app.use('/api/admin/*', async (c, next) => {
  if (c.req.path === '/api/admin/login') {
    return next();
  }
  return adminMiddleware()(c, next);
});

app.get('/api/admin/dashboard', async (c) => {
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);

  const todayStats = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count, COALESCE(SUM(total_price), 0) AS revenue
     FROM appointments WHERE appointment_date = ? AND status IN ('confirmed', 'completed')`
  )
    .bind(today)
    .first();

  const monthStats = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count, COALESCE(SUM(total_price), 0) AS revenue
     FROM appointments WHERE appointment_date LIKE ? AND status IN ('confirmed', 'completed')`
  )
    .bind(`${monthPrefix}%`)
    .first();

  const clientsCount = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM clients').first();
  const pushCount = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM push_subscriptions').first();

  const { results: topServices } = await c.env.DB.prepare(
    `SELECT s.name, COUNT(a.id) AS bookings
     FROM appointments a JOIN services s ON a.service_id = s.id
     WHERE a.status != 'cancelled'
     GROUP BY s.id ORDER BY bookings DESC LIMIT 5`
  ).all();

  return c.json({
    today: todayStats,
    month: monthStats,
    total_clients: clientsCount?.count || 0,
    push_subscribers: pushCount?.count || 0,
    top_services: topServices,
  });
});

app.get('/api/admin/appointments', async (c) => {
  const date = c.req.query('date');
  const status = c.req.query('status');
  const specialistId = c.req.query('specialistId');

  let sql = `
    SELECT a.*, s.name AS service_name, s.duration_minutes, sp.name AS specialist_name
    FROM appointments a
    JOIN services s ON a.service_id = s.id
    LEFT JOIN specialists sp ON a.specialist_id = sp.id
    WHERE 1=1
  `;
  const params = [];

  if (date) {
    sql += ' AND a.appointment_date = ?';
    params.push(date);
  }
  if (status && status !== 'all') {
    sql += ' AND a.status = ?';
    params.push(status);
  }
  if (specialistId) {
    sql += ' AND a.specialist_id = ?';
    params.push(Number(specialistId));
  }

  sql += ' ORDER BY a.appointment_date DESC, a.start_time ASC LIMIT 100';
  const { results } = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json({ appointments: results });
});

app.patch('/api/admin/appointments/:id/status', async (c) => {
  const id = Number(c.req.param('id'));
  const { status } = await c.req.json();
  const validStatuses = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
  if (!validStatuses.includes(status)) {
    return c.json({ error: 'Estado inválido.' }, 400);
  }

  const appt = await c.env.DB.prepare('SELECT * FROM appointments WHERE id = ?').bind(id).first();
  if (!appt) {
    return c.json({ error: 'Cita no encontrada.' }, 404);
  }

  await c.env.DB.prepare('UPDATE appointments SET status = ? WHERE id = ?').bind(status, id).run();

  // Si pasa a 'completed' por primera vez, otorgar puntos de fidelidad
  if (status === 'completed' && appt.status !== 'completed' && appt.client_id) {
    const ptsSetting = await c.env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'loyalty_points_per_visit'"
    ).first();
    const points = Number(ptsSetting?.value || c.env.LOYALTY_POINTS_PER_VISIT || 10);

    await c.env.DB.prepare(
      "UPDATE clients SET loyalty_points = loyalty_points + ?, total_visits = total_visits + 1, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(points, appt.client_id)
      .run();

    await c.env.DB.prepare(
      'INSERT INTO loyalty_transactions (client_id, appointment_id, points_delta, reason) VALUES (?, ?, ?, ?)'
    )
      .bind(appt.client_id, appt.id, points, `Visita completada (${appt.booking_code})`)
      .run();
  }

  // Notificar por Web Push si tiene suscripción
  const { results: subs } = await c.env.DB.prepare(
    'SELECT * FROM push_subscriptions WHERE client_phone = ? OR booking_code = ?'
  )
    .bind(appt.client_phone, appt.booking_code)
    .all();

  const statusMessages = {
    confirmed: `Tu cita ${appt.booking_code} para el ${appt.appointment_date} a las ${appt.start_time} ha sido confirmada.`,
    completed: `¡Gracias por visitarnos! Sumaste puntos en Club Lucely Nails.`,
    cancelled: `Tu cita ${appt.booking_code} ha sido cancelada.`,
  };

  if (statusMessages[status] && subs.length > 0) {
    await Promise.allSettled(
      subs.map((sub) =>
        sendWebPush(
          sub,
          {
            title: 'Lucely Nails — Actualización de Cita',
            body: statusMessages[status],
            url: '/#mis-citas',
          },
          c.env
        )
      )
    );
  }

  return c.json({ message: 'Estado actualizado correctamente.' });
});

app.post('/api/admin/appointments/:id/notify', async (c) => {
  const id = Number(c.req.param('id'));
  const { title, body } = await c.req.json();
  const appt = await c.env.DB.prepare('SELECT * FROM appointments WHERE id = ?').bind(id).first();
  if (!appt) return c.json({ error: 'Cita no encontrada.' }, 404);

  const { results: subs } = await c.env.DB.prepare(
    'SELECT * FROM push_subscriptions WHERE client_phone = ? OR booking_code = ?'
  )
    .bind(appt.client_phone, appt.booking_code)
    .all();

  if (subs.length === 0) {
    return c.json({ error: 'La clienta no tiene notificaciones push activadas.' }, 404);
  }

  const results = await Promise.all(
    subs.map((sub) =>
      sendWebPush(
        sub,
        {
          title: title || 'Recordatorio — Lucely Nails',
          body: body || `Te esperamos el ${appt.appointment_date} a las ${appt.start_time}.`,
          url: '/#mis-citas',
        },
        c.env
      )
    )
  );

  return c.json({ sent: results.filter((r) => r.ok).length, results });
});

// Gestión de Servicios
app.get('/api/admin/services', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM services ORDER BY sort_order ASC, id ASC').all();
  return c.json({ services: results });
});

app.post('/api/admin/services', async (c) => {
  const { name, category, description, duration_minutes, price, image_url, is_featured } = await c.req.json();
  if (!name || !category || !price) {
    return c.json({ error: 'Nombre, categoría y precio son obligatorios.' }, 400);
  }
  const service = await c.env.DB.prepare(
    `INSERT INTO services (name, category, description, duration_minutes, price, image_url, is_featured)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
  )
    .bind(
      name.trim(),
      category.trim(),
      (description || '').trim(),
      Number(duration_minutes || 60),
      Number(price),
      image_url || '/images/service-gel.jpg',
      is_featured ? 1 : 0
    )
    .first();
  return c.json({ service }, 201);
});

app.put('/api/admin/services/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const { name, category, description, duration_minutes, price, image_url, is_featured, is_active } =
    await c.req.json();

  await c.env.DB.prepare(
    `UPDATE services SET
      name = COALESCE(?, name),
      category = COALESCE(?, category),
      description = COALESCE(?, description),
      duration_minutes = COALESCE(?, duration_minutes),
      price = COALESCE(?, price),
      image_url = COALESCE(?, image_url),
      is_featured = COALESCE(?, is_featured),
      is_active = COALESCE(?, is_active)
     WHERE id = ?`
  )
    .bind(
      name ?? null,
      category ?? null,
      description ?? null,
      duration_minutes !== undefined ? Number(duration_minutes) : null,
      price !== undefined ? Number(price) : null,
      image_url ?? null,
      is_featured !== undefined ? (is_featured ? 1 : 0) : null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      id
    )
    .run();

  return c.json({ message: 'Servicio actualizado.' });
});

app.delete('/api/admin/services/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('UPDATE services SET is_active = 0 WHERE id = ?').bind(id).run();
  return c.json({ message: 'Servicio desactivado.' });
});

// Subida de imágenes a Cloudflare R2
app.post('/api/admin/upload', async (c) => {
  if (!c.env.MEDIA_BUCKET) {
    return c.json({ error: 'R2 MEDIA_BUCKET no configurado.' }, 500);
  }
  const formData = await c.req.formData();
  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return c.json({ error: 'Archivo de imagen requerido.' }, 400);
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    return c.json({ error: 'Formato no permitido. Usa JPG, PNG o WebP.' }, 400);
  }

  const ext = file.type.split('/')[1] === 'jpeg' ? 'jpg' : file.type.split('/')[1];
  const key = `nail-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  await c.env.MEDIA_BUCKET.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type },
  });

  return c.json({ key, url: `/api/media/${key}` }, 201);
});

// Clientas y Fidelización
app.get('/api/admin/clients', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM clients ORDER BY total_visits DESC, id DESC LIMIT 100'
  ).all();
  return c.json({ clients: results });
});

app.post('/api/admin/clients/:id/loyalty', async (c) => {
  const id = Number(c.req.param('id'));
  const { pointsDelta, reason } = await c.req.json();
  const delta = Number(pointsDelta);
  if (!delta || !reason) {
    return c.json({ error: 'Se requiere cantidad de puntos y motivo.' }, 400);
  }

  const client = await c.env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
  if (!client) return c.json({ error: 'Clienta no encontrada.' }, 404);

  const newPoints = Math.max(0, client.loyalty_points + delta);
  await c.env.DB.prepare("UPDATE clients SET loyalty_points = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(newPoints, id)
    .run();

  await c.env.DB.prepare(
    'INSERT INTO loyalty_transactions (client_id, points_delta, reason) VALUES (?, ?, ?)'
  )
    .bind(id, delta, reason.trim())
    .run();

  return c.json({ loyalty_points: newPoints });
});

// Bloqueos de horario / días festivos
app.get('/api/admin/blocked-slots', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT b.*, sp.name AS specialist_name FROM blocked_slots b
     LEFT JOIN specialists sp ON b.specialist_id = sp.id
     ORDER BY b.blocked_date DESC`
  ).all();
  return c.json({ blocked_slots: results });
});

app.post('/api/admin/blocked-slots', async (c) => {
  const { specialistId, blockedDate, startTime, endTime, reason } = await c.req.json();
  if (!blockedDate) return c.json({ error: 'Fecha requerida.' }, 400);

  const row = await c.env.DB.prepare(
    'INSERT INTO blocked_slots (specialist_id, blocked_date, start_time, end_time, reason) VALUES (?, ?, ?, ?, ?) RETURNING *'
  )
    .bind(specialistId ? Number(specialistId) : null, blockedDate, startTime || null, endTime || null, reason || null)
    .first();

  return c.json({ blocked_slot: row }, 201);
});

app.delete('/api/admin/blocked-slots/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM blocked_slots WHERE id = ?').bind(id).run();
  return c.json({ message: 'Bloqueo eliminado.' });
});

// Difusión Push a todas las clientas suscritas
app.post('/api/admin/push/broadcast', async (c) => {
  const { title, body, url } = await c.req.json();
  if (!title || !body) return c.json({ error: 'Título y mensaje requeridos.' }, 400);

  const { results: subs } = await c.env.DB.prepare('SELECT * FROM push_subscriptions').all();
  const outcomes = await Promise.allSettled(
    subs.map((sub) => sendWebPush(sub, { title, body, url: url || '/' }, c.env))
  );

  const sent = outcomes.filter((o) => o.status === 'fulfilled' && o.value.ok).length;
  return c.json({ total: subs.length, sent });
});

export default {
  fetch: app.fetch,

  // Cron Trigger: recordatorio automático para citas de mañana
  async scheduled(event, env, ctx) {
    const tomorrow = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);
    const { results: appts } = await env.DB.prepare(
      `SELECT a.*, s.name AS service_name FROM appointments a
       JOIN services s ON a.service_id = s.id
       WHERE a.appointment_date = ? AND a.status = 'confirmed' AND a.reminder_sent = 0`
    )
      .bind(tomorrow)
      .all();

    for (const appt of appts) {
      const { results: subs } = await env.DB.prepare(
        'SELECT * FROM push_subscriptions WHERE client_phone = ? OR booking_code = ?'
      )
        .bind(appt.client_phone, appt.booking_code)
        .all();

      for (const sub of subs) {
        await sendWebPush(
          sub,
          {
            title: 'Recordatorio de tu cita — Lucely Nails',
            body: `Mañana te esperamos a las ${appt.start_time} para tu ${appt.service_name}.`,
            url: '/#mis-citas',
          },
          env
        );
      }

      await env.DB.prepare('UPDATE appointments SET reminder_sent = 1 WHERE id = ?')
        .bind(appt.id)
        .run();
    }
  },
};
