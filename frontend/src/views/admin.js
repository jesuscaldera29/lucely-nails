import { api, resolveMediaUrl } from '../api.js';
import { createIcons, icons } from 'lucide';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATUS_BADGE = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-emerald-100 text-emerald-800',
  completed: 'bg-gold/20 text-ink',
  cancelled: 'bg-rose/40 text-ink/70',
  no_show: 'bg-stone-200 text-stone-700',
};

const STATUS_LABEL = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No asistió',
};

export function renderAdminView(container, { onExitAdmin, showToast }) {
  const state = {
    token: sessionStorage.getItem('lucely_admin_token'),
    tab: 'agenda',
    dashboard: null,
    appointments: [],
    services: [],
    clients: [],
    blockedSlots: [],
    filterDate: '',
    filterStatus: 'all',
  };

  async function loadAll() {
    try {
      const [dash, appts, svcs, clis, blocks] = await Promise.all([
        api.adminDashboard(),
        api.adminAppointments({ date: state.filterDate, status: state.filterStatus }),
        api.adminServices(),
        api.adminClients(),
        api.adminBlockedSlots(),
      ]);
      state.dashboard = dash;
      state.appointments = appts.appointments;
      state.services = svcs.services;
      state.clients = clis.clients;
      state.blockedSlots = blocks.blocked_slots;
      draw();
    } catch (err) {
      if (err.status === 401) {
        sessionStorage.removeItem('lucely_admin_token');
        state.token = null;
        draw();
      } else {
        showToast(err.message, 'error');
      }
    }
  }

  function draw() {
    if (!state.token) {
      container.innerHTML = `
        <div class="min-h-screen bg-cream flex items-center justify-center p-4">
          <div class="card-luxury rounded-3xl p-8 w-full max-w-md animate-fade-up">
            <div class="text-center mb-6">
              <span class="inline-flex items-center justify-center w-14 h-14 rounded-full bg-rose/40 text-gold mb-3">
                <i data-lucide="shield-check" class="w-7 h-7"></i>
              </span>
              <h2 class="font-display text-2xl font-semibold text-ink">Administración Lucely Nails</h2>
              <p class="text-sm text-ink/70 mt-1">Ingresa tu contraseña de administradora</p>
            </div>
            <form id="admin-login-form" class="space-y-4">
              <div>
                <label class="block text-xs uppercase tracking-wider text-ink/70 mb-1.5">Contraseña</label>
                <input type="password" id="admin-password" required
                  class="w-full rounded-xl border border-nude bg-cream/40 px-4 py-3 text-sm focus:outline-none focus:border-gold"
                  placeholder="••••••••••••" />
              </div>
              <button type="submit" class="btn-gold w-full py-3 rounded-xl font-medium text-sm">
                Ingresar al Panel
              </button>
              <button type="button" id="admin-back-btn" class="w-full py-2.5 text-sm text-ink/70 hover:text-ink">
                ← Volver a la página pública
              </button>
            </form>
          </div>
        </div>
      `;
      createIcons({ icons });
      container.querySelector('#admin-back-btn').onclick = onExitAdmin;
      container.querySelector('#admin-login-form').onsubmit = async (e) => {
        e.preventDefault();
        const password = container.querySelector('#admin-password').value;
        try {
          const res = await api.adminLogin(password);
          sessionStorage.setItem('lucely_admin_token', res.token);
          state.token = res.token;
          showToast('Bienvenida al panel de administración');
          loadAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
      return;
    }

    const d = state.dashboard || {
      today: { count: 0, revenue: 0 },
      month: { count: 0, revenue: 0 },
      total_clients: 0,
      push_subscribers: 0,
    };

    container.innerHTML = `
      <div class="min-h-screen bg-cream pb-16">
        <header class="glass-cream border-b border-nude/50 sticky top-0 z-30">
          <div class="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
            <div class="flex items-center gap-3">
              <span class="w-9 h-9 rounded-full bg-gold/15 text-gold flex items-center justify-center font-display font-bold">LN</span>
              <div>
                <h1 class="font-display text-lg font-semibold leading-tight">Panel Lucely Nails</h1>
                <p class="text-xs text-ink/60">Gestión integral del estudio</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <button id="admin-exit-btn" class="px-3 py-1.5 rounded-full border border-nude text-xs font-medium hover:bg-white">
                Ver Sitio
              </button>
              <button id="admin-logout-btn" class="px-3 py-1.5 rounded-full bg-ink text-white text-xs font-medium">
                Salir
              </button>
            </div>
          </div>
        </header>

        <main class="max-w-6xl mx-auto px-4 pt-6 space-y-6">
          <!-- KPIs -->
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div class="card-luxury rounded-2xl p-4">
              <p class="text-xs text-ink/60 uppercase tracking-wider">Citas Hoy</p>
              <p class="font-display text-2xl font-semibold mt-1">${d.today.count}</p>
              <p class="text-xs text-gold mt-1">$${Number(d.today.revenue).toFixed(2)} est.</p>
            </div>
            <div class="card-luxury rounded-2xl p-4">
              <p class="text-xs text-ink/60 uppercase tracking-wider">Ingresos Mes</p>
              <p class="font-display text-2xl font-semibold mt-1">$${Number(d.month.revenue).toFixed(0)}</p>
              <p class="text-xs text-ink/60 mt-1">${d.month.count} citas</p>
            </div>
            <div class="card-luxury rounded-2xl p-4">
              <p class="text-xs text-ink/60 uppercase tracking-wider">Clientas Club</p>
              <p class="font-display text-2xl font-semibold mt-1">${d.total_clients}</p>
              <p class="text-xs text-ink/60 mt-1">Registradas</p>
            </div>
            <div class="card-luxury rounded-2xl p-4">
              <p class="text-xs text-ink/60 uppercase tracking-wider">Alertas Push</p>
              <p class="font-display text-2xl font-semibold mt-1">${d.push_subscribers}</p>
              <p class="text-xs text-ink/60 mt-1">Dispositivos activos</p>
            </div>
          </div>

          <!-- Tabs -->
          <div class="flex gap-2 overflow-x-auto pb-1">
            ${[
              ['agenda', 'Agenda', 'calendar'],
              ['services', 'Servicios & R2', 'sparkles'],
              ['clients', 'Clientas & Puntos', 'award'],
              ['blocks', 'Bloqueos', 'clock'],
              ['push', 'Notificaciones', 'bell'],
            ]
              .map(
                ([id, label, icon]) => `
              <button data-tab="${id}" class="admin-tab flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition ${
                  state.tab === id ? 'bg-ink text-white' : 'bg-white text-ink/70 border border-nude/60 hover:border-gold'
                }">
                <i data-lucide="${icon}" class="w-4 h-4"></i>
                ${label}
              </button>`
              )
              .join('')}
          </div>

          <section id="admin-tab-content"></section>
        </main>
      </div>
    `;

    container.querySelector('#admin-exit-btn').onclick = onExitAdmin;
    container.querySelector('#admin-logout-btn').onclick = () => {
      sessionStorage.removeItem('lucely_admin_token');
      state.token = null;
      draw();
    };
    container.querySelectorAll('.admin-tab').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        draw();
      };
    });

    renderTabContent();
    createIcons({ icons });
  }

  function renderTabContent() {
    const el = container.querySelector('#admin-tab-content');
    if (state.tab === 'agenda') {
      el.innerHTML = `
        <div class="card-luxury rounded-3xl p-5 space-y-4">
          <div class="flex flex-wrap gap-3 items-center justify-between">
            <h2 class="font-display text-xl font-semibold">Agenda de Citas</h2>
            <div class="flex flex-wrap gap-2">
              <input type="date" id="filter-date" value="${esc(state.filterDate)}" class="rounded-xl border border-nude px-3 py-1.5 text-sm bg-cream/40" />
              <select id="filter-status" class="rounded-xl border border-nude px-3 py-1.5 text-sm bg-cream/40">
                <option value="all" ${state.filterStatus === 'all' ? 'selected' : ''}>Todos los estados</option>
                <option value="confirmed" ${state.filterStatus === 'confirmed' ? 'selected' : ''}>Confirmadas</option>
                <option value="completed" ${state.filterStatus === 'completed' ? 'selected' : ''}>Completadas</option>
                <option value="cancelled" ${state.filterStatus === 'cancelled' ? 'selected' : ''}>Canceladas</option>
              </select>
              <button id="refresh-agenda" class="px-3 py-1.5 rounded-xl bg-cream border border-nude text-sm">Actualizar</button>
            </div>
          </div>

          <div class="space-y-3">
            ${
              state.appointments.length === 0
                ? '<p class="text-sm text-ink/60 py-8 text-center">No hay citas registradas para este filtro.</p>'
                : state.appointments
                    .map(
                      (a) => `
                <div class="border border-nude/50 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-cream/20">
                  <div>
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-white border border-nude">${esc(a.booking_code)}</span>
                      <span class="text-xs px-2.5 py-0.5 rounded-full font-medium ${STATUS_BADGE[a.status] || ''}">${STATUS_LABEL[a.status] || esc(a.status)}</span>
                      <span class="text-xs text-ink/60">${esc(a.appointment_date)} · ${esc(a.start_time)} - ${esc(a.end_time)}</span>
                    </div>
                    <p class="font-medium text-ink mt-1.5">${esc(a.client_name)} <span class="text-xs text-ink/60">(${esc(a.client_phone)})</span></p>
                    <p class="text-sm text-ink/80">${esc(a.service_name)} · con ${esc(a.specialist_name || 'Por asignar')} · <strong class="text-gold">$${Number(a.total_price).toFixed(2)}</strong></p>
                    ${a.notes ? `<p class="text-xs text-ink/60 mt-1 italic">Nota: ${esc(a.notes)}</p>` : ''}
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    ${
                      a.status !== 'completed' && a.status !== 'cancelled'
                        ? `<button data-id="${a.id}" data-status="completed" class="appt-status-btn px-3 py-1.5 rounded-xl bg-gold text-white text-xs font-medium">Completar (+Pts)</button>`
                        : ''
                    }
                    ${
                      a.status !== 'cancelled' && a.status !== 'completed'
                        ? `<button data-id="${a.id}" data-status="cancelled" class="appt-status-btn px-3 py-1.5 rounded-xl border border-nude text-xs hover:bg-rose/30">Cancelar</button>`
                        : ''
                    }
                    <button data-id="${a.id}" class="appt-push-btn px-3 py-1.5 rounded-xl border border-gold/50 text-gold text-xs hover:bg-gold/10">Recordar Push</button>
                  </div>
                </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;

      el.querySelector('#filter-date').onchange = (e) => {
        state.filterDate = e.target.value;
        loadAll();
      };
      el.querySelector('#filter-status').onchange = (e) => {
        state.filterStatus = e.target.value;
        loadAll();
      };
      el.querySelector('#refresh-agenda').onclick = loadAll;

      el.querySelectorAll('.appt-status-btn').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await api.adminUpdateAppointmentStatus(btn.dataset.id, btn.dataset.status);
            showToast('Cita actualizada');
            loadAll();
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
      });

      el.querySelectorAll('.appt-push-btn').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await api.adminNotifyAppointment(btn.dataset.id, {});
            showToast('Recordatorio push enviado a la clienta');
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
      });
    } else if (state.tab === 'services') {
      el.innerHTML = `
        <div class="grid lg:grid-cols-3 gap-6">
          <form id="new-service-form" class="card-luxury rounded-3xl p-5 space-y-3 h-fit">
            <h3 class="font-display text-lg font-semibold">Nuevo Servicio</h3>
            <input name="name" required placeholder="Nombre del servicio" class="w-full rounded-xl border border-nude px-3 py-2 text-sm" />
            <select name="category" class="w-full rounded-xl border border-nude px-3 py-2 text-sm">
              <option>Manicura</option>
              <option>Acrílicas & Gel</option>
              <option>Pedicura</option>
              <option>Nail Art</option>
              <option>Spa & Cuidado</option>
            </select>
            <div class="grid grid-cols-2 gap-2">
              <input name="price" type="number" step="0.01" required placeholder="Precio ($)" class="rounded-xl border border-nude px-3 py-2 text-sm" />
              <input name="duration_minutes" type="number" required value="60" placeholder="Minutos" class="rounded-xl border border-nude px-3 py-2 text-sm" />
            </div>
            <textarea name="description" rows="2" placeholder="Descripción elegante..." class="w-full rounded-xl border border-nude px-3 py-2 text-sm"></textarea>
            <div>
              <label class="block text-xs text-ink/70 mb-1">Subir foto a Cloudflare R2 (opcional)</label>
              <input type="file" id="r2-file-input" accept="image/jpeg,image/png,image/webp" class="text-xs w-full" />
              <input name="image_url" id="service-image-url" type="hidden" value="/images/service-gel.jpg" />
              <p id="r2-upload-status" class="text-xs text-gold mt-1"></p>
            </div>
            <button type="submit" class="btn-gold w-full py-2.5 rounded-xl text-sm font-medium">Guardar Servicio</button>
          </form>

          <div class="lg:col-span-2 card-luxury rounded-3xl p-5 space-y-3">
            <h3 class="font-display text-lg font-semibold">Catálogo Actual</h3>
            <div class="space-y-2.5">
              ${state.services
                .map(
                  (s) => `
                <div class="flex items-center justify-between gap-3 border border-nude/50 rounded-2xl p-3">
                  <div class="flex items-center gap-3">
                    <img src="${esc(resolveMediaUrl(s.image_url))}" alt="${esc(s.name)}" class="w-14 h-14 rounded-xl object-cover" />
                    <div>
                      <p class="font-medium text-sm">${esc(s.name)} ${s.is_active ? '' : '<span class="text-xs text-rose-600">(Inactivo)</span>'}</p>
                      <p class="text-xs text-ink/60">${esc(s.category)} · ${s.duration_minutes} min · $${Number(s.price).toFixed(2)}</p>
                    </div>
                  </div>
                  <button data-id="${s.id}" data-active="${s.is_active}" class="toggle-svc-btn px-3 py-1.5 rounded-xl border border-nude text-xs">
                    ${s.is_active ? 'Desactivar' : 'Activar'}
                  </button>
                </div>`
                )
                .join('')}
            </div>
          </div>
        </div>
      `;

      el.querySelector('#r2-file-input').onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const statusEl = el.querySelector('#r2-upload-status');
        statusEl.textContent = 'Subiendo a R2...';
        try {
          const res = await api.adminUploadImage(file);
          el.querySelector('#service-image-url').value = res.url;
          statusEl.textContent = '✓ Imagen subida a Cloudflare R2';
        } catch (err) {
          statusEl.textContent = err.message;
        }
      };

      el.querySelector('#new-service-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.adminCreateService(Object.fromEntries(fd.entries()));
          showToast('Servicio creado');
          loadAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      el.querySelectorAll('.toggle-svc-btn').forEach((btn) => {
        btn.onclick = async () => {
          const nextActive = btn.dataset.active === '1' ? 0 : 1;
          await api.adminUpdateService(btn.dataset.id, { is_active: nextActive });
          showToast('Estado de servicio actualizado');
          loadAll();
        };
      });
    } else if (state.tab === 'clients') {
      el.innerHTML = `
        <div class="card-luxury rounded-3xl p-5 space-y-3">
          <h3 class="font-display text-xl font-semibold">Clientas & Club Lucely</h3>
          <div class="space-y-2.5">
            ${state.clients
              .map(
                (c) => `
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-nude/50 rounded-2xl p-3.5">
                <div>
                  <p class="font-medium">${esc(c.name)} <span class="text-xs text-ink/60">· ${esc(c.phone)}</span></p>
                  <p class="text-xs text-ink/70">${c.total_visits} visitas completadas · <strong class="text-gold">${c.loyalty_points} puntos</strong></p>
                </div>
                <div class="flex gap-2">
                  <button data-id="${c.id}" data-delta="10" class="loyalty-btn px-3 py-1.5 rounded-xl bg-gold/15 text-ink text-xs font-medium">+10 pts</button>
                  <button data-id="${c.id}" data-delta="-50" class="loyalty-btn px-3 py-1.5 rounded-xl border border-nude text-xs">Canjear (-50 pts)</button>
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      `;
      el.querySelectorAll('.loyalty-btn').forEach((btn) => {
        btn.onclick = async () => {
          const delta = Number(btn.dataset.delta);
          await api.adminAdjustLoyalty(btn.dataset.id, {
            pointsDelta: delta,
            reason: delta > 0 ? 'Bono manual administradora' : 'Canje de premio Club Lucely',
          });
          showToast('Puntos actualizados');
          loadAll();
        };
      });
    } else if (state.tab === 'blocks') {
      el.innerHTML = `
        <div class="grid md:grid-cols-2 gap-6">
          <form id="block-form" class="card-luxury rounded-3xl p-5 space-y-3 h-fit">
            <h3 class="font-display text-lg font-semibold">Bloquear Fecha o Horario</h3>
            <input type="date" name="blockedDate" required class="w-full rounded-xl border border-nude px-3 py-2 text-sm" />
            <div class="grid grid-cols-2 gap-2">
              <input type="time" name="startTime" class="rounded-xl border border-nude px-3 py-2 text-sm" />
              <input type="time" name="endTime" class="rounded-xl border border-nude px-3 py-2 text-sm" />
            </div>
            <input name="reason" placeholder="Motivo (ej. Día festivo)" class="w-full rounded-xl border border-nude px-3 py-2 text-sm" />
            <button type="submit" class="btn-gold w-full py-2.5 rounded-xl text-sm font-medium">Agregar Bloqueo</button>
          </form>
          <div class="card-luxury rounded-3xl p-5 space-y-2.5">
            <h3 class="font-display text-lg font-semibold">Bloqueos Activos</h3>
            ${
              state.blockedSlots.length === 0
                ? '<p class="text-sm text-ink/60">No hay fechas bloqueadas.</p>'
                : state.blockedSlots
                    .map(
                      (b) => `
                  <div class="flex items-center justify-between border border-nude/50 rounded-xl p-3 text-sm">
                    <div>
                      <p class="font-medium">${esc(b.blocked_date)} ${b.start_time ? `(${esc(b.start_time)} - ${esc(b.end_time)})` : '(Todo el día)'}</p>
                      <p class="text-xs text-ink/60">${esc(b.reason || 'Sin motivo')}</p>
                    </div>
                    <button data-id="${b.id}" class="del-block text-xs text-rose-700 hover:underline">Eliminar</button>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;
      el.querySelector('#block-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        await api.adminCreateBlockedSlot(Object.fromEntries(fd.entries()));
        showToast('Bloqueo registrado');
        loadAll();
      };
      el.querySelectorAll('.del-block').forEach((btn) => {
        btn.onclick = async () => {
          await api.adminDeleteBlockedSlot(btn.dataset.id);
          showToast('Bloqueo eliminado');
          loadAll();
        };
      });
    } else if (state.tab === 'push') {
      el.innerHTML = `
        <form id="broadcast-form" class="card-luxury rounded-3xl p-6 max-w-xl space-y-4">
          <h3 class="font-display text-xl font-semibold">Enviar Notificación Cloud Push</h3>
          <p class="text-xs text-ink/70">Envía un aviso instantáneo a todas las clientas que instalaron la app o activaron alertas.</p>
          <input name="title" required placeholder="Título (ej. ¡20% en Pedicura Spa este viernes!)" class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm" />
          <textarea name="body" required rows="3" placeholder="Mensaje para tus clientas..." class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm"></textarea>
          <button type="submit" class="btn-gold px-6 py-2.5 rounded-xl text-sm font-medium">Enviar a ${d.push_subscribers} suscriptoras</button>
        </form>
      `;
      el.querySelector('#broadcast-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const res = await api.adminBroadcastPush(Object.fromEntries(fd.entries()));
        showToast(`Notificación enviada a ${res.sent} de ${res.total} dispositivos`);
        e.target.reset();
      };
    }
  }

  if (state.token) {
    loadAll();
  } else {
    draw();
  }
}
