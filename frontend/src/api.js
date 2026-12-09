const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function resolveMediaUrl(url) {
  if (!url) return '/images/service-gel.jpg';
  if (url.startsWith('/api/') && API_BASE) {
    return `${API_BASE}${url}`;
  }
  return url;
}

async function request(path, options = {}) {
  const token = sessionStorage.getItem('lucely_admin_token');
  const headers = { ...(options.headers || {}) };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token && path.startsWith('/api/admin') && path !== '/api/admin/login') {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getConfig: () => request('/api/config'),
  getServices: (category = '') =>
    request(`/api/services${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  getSpecialists: () => request('/api/specialists'),
  getGallery: () => request('/api/gallery'),
  getAvailability: ({ date, serviceId, specialistId }) => {
    const params = new URLSearchParams({ date, serviceId: String(serviceId) });
    if (specialistId) params.set('specialistId', String(specialistId));
    return request(`/api/availability?${params.toString()}`);
  },
  createAppointment: (payload) =>
    request('/api/appointments', { method: 'POST', body: JSON.stringify(payload) }),
  lookupAppointments: ({ phone, code }) => {
    const params = new URLSearchParams({ phone });
    if (code) params.set('code', code);
    return request(`/api/appointments/lookup?${params.toString()}`);
  },
  cancelAppointment: (payload) =>
    request('/api/appointments/cancel', { method: 'POST', body: JSON.stringify(payload) }),
  getLoyalty: (phone) => request(`/api/loyalty?phone=${encodeURIComponent(phone)}`),
  subscribePush: (payload) =>
    request('/api/push/subscribe', { method: 'POST', body: JSON.stringify(payload) }),
  registerDeviceToken: (payload) =>
    request('/api/push/register-device', { method: 'POST', body: JSON.stringify(payload) }),

  // Admin
  adminLogin: (password) =>
    request('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }),
  adminDashboard: () => request('/api/admin/dashboard'),
  adminAppointments: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.date) params.set('date', filters.date);
    if (filters.status) params.set('status', filters.status);
    return request(`/api/admin/appointments?${params.toString()}`);
  },
  adminUpdateAppointmentStatus: (id, status) =>
    request(`/api/admin/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  adminNotifyAppointment: (id, payload) =>
    request(`/api/admin/appointments/${id}/notify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminServices: () => request('/api/admin/services'),
  adminCreateService: (payload) =>
    request('/api/admin/services', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateService: (id, payload) =>
    request(`/api/admin/services/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminUploadImage: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return request('/api/admin/upload', { method: 'POST', body: formData });
  },
  adminClients: () => request('/api/admin/clients'),
  adminAdjustLoyalty: (clientId, payload) =>
    request(`/api/admin/clients/${clientId}/loyalty`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminBlockedSlots: () => request('/api/admin/blocked-slots'),
  adminCreateBlockedSlot: (payload) =>
    request('/api/admin/blocked-slots', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeleteBlockedSlot: (id) =>
    request(`/api/admin/blocked-slots/${id}`, { method: 'DELETE' }),
  adminBroadcastPush: (payload) =>
    request('/api/admin/push/broadcast', { method: 'POST', body: JSON.stringify(payload) }),
};
