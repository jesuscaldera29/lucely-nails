import './style.css';
import { createIcons, icons } from 'lucide';
import { api, resolveMediaUrl } from './api.js';
import { initNativeAndroidPush, registerServiceWorker, subscribeToCloudPush } from './push.js';
import { downloadAppointmentICS } from './ics.js';
import { renderAdminView } from './views/admin.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const appEl = document.getElementById('app');

const state = {
  config: {
    salon_name: 'Lucely Nails',
    salon_slogan: 'Uñas siempre bellas',
    turnstile_site_key: '',
    vapid_public_key: '',
    settings: {},
  },
  services: [],
  specialists: [],
  gallery: [],
  selectedCategory: 'Todas',
  // Booking wizard
  bookingStep: 1,
  booking: {
    serviceId: null,
    specialistId: '',
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    startTime: '',
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    notes: '',
    turnstileToken: '',
  },
  slots: [],
  slotsLoading: false,
  slotsMessage: '',
  confirmedAppointment: null,
  // Client lookup & loyalty
  lookupResults: null,
  loyaltyData: null,
  // PWA install prompt
  deferredPrompt: null,
  turnstileWidgetId: null,
};

function showToast(message, type = 'success') {
  const existing = document.getElementById('lucely-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'lucely-toast';
  toast.className = `fixed top-5 right-5 z-50 px-5 py-3 rounded-2xl shadow-luxury text-sm font-medium animate-fade-up flex items-center gap-2 ${
    type === 'error' ? 'bg-ink text-rose border border-rose/40' : 'bg-ink text-cream border border-gold/40'
  }`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredPrompt = e;
  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) installBtn.classList.remove('hidden');
});

async function loadInitialData() {
  try {
    const [cfg, svcs, specs, gal] = await Promise.all([
      api.getConfig(),
      api.getServices(),
      api.getSpecialists(),
      api.getGallery(),
    ]);
    state.config = cfg;
    state.services = svcs.services;
    state.specialists = specs.specialists;
    state.gallery = gal.items;
    if (state.services.length > 0 && !state.booking.serviceId) {
      state.booking.serviceId = state.services[0].id;
    }
  } catch (err) {
    showToast('Conectando con el estudio... verifica que el Worker esté activo.', 'error');
  }
}

async function fetchSlots() {
  if (!state.booking.serviceId || !state.booking.date) return;
  state.slotsLoading = true;
  state.slotsMessage = '';
  renderBookingSection();
  try {
    const res = await api.getAvailability({
      date: state.booking.date,
      serviceId: state.booking.serviceId,
      specialistId: state.booking.specialistId || undefined,
    });
    state.slots = res.slots || [];
    state.slotsMessage = res.message || '';
    if (!state.slots.some((s) => s.start_time === state.booking.startTime)) {
      state.booking.startTime = '';
    }
  } catch (err) {
    state.slots = [];
    state.slotsMessage = err.message;
  } finally {
    state.slotsLoading = false;
    renderBookingSection();
  }
}

function mountTurnstile() {
  const container = document.getElementById('turnstile-container');
  if (!container) return;
  const siteKey = state.config.turnstile_site_key || import.meta.env.VITE_TURNSTILE_SITE_KEY;
  if (!siteKey || typeof window.turnstile === 'undefined') {
    if (!siteKey) {
      container.innerHTML =
        '<p class="text-xs text-ink/55 italic">Protección Turnstile lista para producción (modo local activo).</p>';
    }
    return;
  }
  container.innerHTML = '';
  state.turnstileWidgetId = window.turnstile.render(container, {
    sitekey: siteKey,
    theme: 'light',
    callback: (token) => {
      state.booking.turnstileToken = token;
    },
    'expired-callback': () => {
      state.booking.turnstileToken = '';
    },
  });
}

function renderBookingSection() {
  const host = document.getElementById('booking-wizard-host');
  if (!host) return;

  if (state.confirmedAppointment) {
    const a = state.confirmedAppointment;
    host.innerHTML = `
      <div class="card-luxury rounded-3xl p-6 sm:p-10 text-center max-w-xl mx-auto animate-fade-up">
        <div class="w-16 h-16 rounded-full bg-gold/15 text-gold flex items-center justify-center mx-auto mb-4">
          <i data-lucide="check-circle-2" class="w-9 h-9"></i>
        </div>
        <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Reserva Confirmada</span>
        <h3 class="font-display text-3xl font-semibold mt-1">¡Te esperamos, ${esc(a.client_name)}!</h3>
        <p class="text-sm text-ink/70 mt-2">Guarda tu código de reserva para consultar o gestionar tu cita.</p>

        <div class="my-6 bg-cream/70 border border-nude rounded-2xl p-5 text-left space-y-2 text-sm">
          <div class="flex justify-between">
            <span class="text-ink/60">Código:</span>
            <strong class="font-mono text-ink">${esc(a.booking_code)}</strong>
          </div>
          <div class="flex justify-between">
            <span class="text-ink/60">Servicio:</span>
            <strong>${esc(a.service_name)}</strong>
          </div>
          <div class="flex justify-between">
            <span class="text-ink/60">Especialista:</span>
            <span>${esc(a.specialist_name)}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-ink/60">Fecha y Hora:</span>
            <span>${esc(a.appointment_date)} · ${esc(a.start_time)}</span>
          </div>
          <div class="flex justify-between border-t border-nude/60 pt-2">
            <span class="text-ink/60">Total estimado:</span>
            <strong class="text-gold">$${Number(a.total_price).toFixed(2)}</strong>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row gap-3 justify-center">
          <button id="btn-download-ics" class="px-5 py-3 rounded-xl border border-nude bg-white text-sm font-medium flex items-center justify-center gap-2 hover:border-gold">
            <i data-lucide="calendar-plus" class="w-4 h-4 text-gold"></i> Agregar a mi Calendario
          </button>
          <button id="btn-enable-push-booking" class="btn-gold px-5 py-3 rounded-xl text-sm font-medium flex items-center justify-center gap-2">
            <i data-lucide="bell-ring" class="w-4 h-4"></i> Activar Recordatorios Push
          </button>
        </div>

        <button id="btn-new-booking" class="mt-6 text-xs text-ink/60 underline hover:text-ink">
          Agendar otra cita
        </button>
      </div>
    `;
    createIcons({ icons });
    host.querySelector('#btn-download-ics').onclick = () => downloadAppointmentICS(a);
    host.querySelector('#btn-enable-push-booking').onclick = async () => {
      try {
        await subscribeToCloudPush(state.config.vapid_public_key, {
          clientPhone: a.client_phone,
          bookingCode: a.booking_code,
        });
        showToast('¡Recordatorios Push activados para tu cita!');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    host.querySelector('#btn-new-booking').onclick = () => {
      state.confirmedAppointment = null;
      state.bookingStep = 1;
      state.booking.startTime = '';
      renderBookingSection();
    };
    return;
  }

  const selectedService = state.services.find((s) => s.id === state.booking.serviceId);

  host.innerHTML = `
    <div class="card-luxury rounded-3xl p-5 sm:p-8 max-w-3xl mx-auto">
      <!-- Indicador de pasos -->
      <div class="flex items-center justify-between mb-7 border-b border-nude/40 pb-4">
        ${[
          [1, 'Servicio'],
          [2, 'Especialista'],
          [3, 'Fecha y Hora'],
          [4, 'Tus Datos'],
        ]
          .map(
            ([num, label]) => `
          <button data-step="${num}" class="wizard-step-pill flex items-center gap-2 text-xs sm:text-sm font-medium ${
              state.bookingStep === num
                ? 'text-ink'
                : state.bookingStep > num
                ? 'text-gold'
                : 'text-ink/40'
            }">
            <span class="w-6 h-6 rounded-full flex items-center justify-center text-xs ${
              state.bookingStep === num
                ? 'bg-ink text-white'
                : state.bookingStep > num
                ? 'bg-gold text-white'
                : 'bg-cream border border-nude text-ink/50'
            }">${num}</span>
            <span class="hidden sm:inline">${label}</span>
          </button>`
          )
          .join('')}
      </div>

      ${
        state.bookingStep === 1
          ? `
        <div class="space-y-4 animate-fade-up">
          <h3 class="font-display text-2xl font-semibold">1. Elige tu tratamiento</h3>
          <div class="grid sm:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
            ${state.services
              .map(
                (s) => `
              <button type="button" data-svc-id="${s.id}" class="pick-service text-left p-3.5 rounded-2xl border transition flex items-center gap-3 ${
                  state.booking.serviceId === s.id
                    ? 'border-gold bg-cream/60 shadow-sm'
                    : 'border-nude/50 hover:border-gold/60 bg-white'
                }">
                <img src="${esc(resolveMediaUrl(s.image_url))}" alt="${esc(s.name)}" class="w-14 h-14 rounded-xl object-cover shrink-0" />
                <div class="min-w-0 flex-1">
                  <p class="font-medium text-sm truncate">${esc(s.name)}</p>
                  <p class="text-xs text-ink/60">${s.duration_minutes} min · <strong class="text-gold">$${Number(s.price).toFixed(2)}</strong></p>
                </div>
              </button>`
              )
              .join('')}
          </div>
          <div class="flex justify-end pt-2">
            <button id="next-step-1" class="btn-gold px-6 py-3 rounded-xl text-sm font-medium">Continuar →</button>
          </div>
        </div>`
          : ''
      }

      ${
        state.bookingStep === 2
          ? `
        <div class="space-y-4 animate-fade-up">
          <h3 class="font-display text-2xl font-semibold">2. Elige tu especialista</h3>
          <div class="grid sm:grid-cols-2 gap-3">
            <button type="button" data-spec-id="" class="pick-spec text-left p-4 rounded-2xl border transition ${
              !state.booking.specialistId ? 'border-gold bg-cream/60' : 'border-nude/50 bg-white'
            }">
              <p class="font-medium text-sm">Cualquier especialista disponible</p>
              <p class="text-xs text-ink/60 mt-1">Te asignamos el primer horario libre</p>
            </button>
            ${state.specialists
              .map(
                (sp) => `
              <button type="button" data-spec-id="${sp.id}" class="pick-spec text-left p-4 rounded-2xl border transition ${
                  String(state.booking.specialistId) === String(sp.id)
                    ? 'border-gold bg-cream/60'
                    : 'border-nude/50 bg-white'
                }">
                <p class="font-medium text-sm">${esc(sp.name)}</p>
                <p class="text-xs text-gold">${esc(sp.role)}</p>
              </button>`
              )
              .join('')}
          </div>
          <div class="flex justify-between pt-2">
            <button id="prev-step-2" class="px-5 py-2.5 rounded-xl border border-nude text-sm">← Atrás</button>
            <button id="next-step-2" class="btn-gold px-6 py-3 rounded-xl text-sm font-medium">Ver Horarios →</button>
          </div>
        </div>`
          : ''
      }

      ${
        state.bookingStep === 3
          ? `
        <div class="space-y-4 animate-fade-up">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 class="font-display text-2xl font-semibold">3. Fecha y Hora</h3>
            <input type="date" id="booking-date-input" min="${new Date().toISOString().slice(0, 10)}" value="${esc(state.booking.date)}"
              class="rounded-xl border border-nude px-4 py-2 text-sm bg-cream/40 focus:outline-none focus:border-gold" />
          </div>
          ${
            state.slotsLoading
              ? '<p class="text-sm text-ink/60 py-8 text-center">Consultando disponibilidad en tiempo real...</p>'
              : state.slots.length === 0
              ? `<p class="text-sm text-ink/70 py-8 text-center bg-cream/40 rounded-2xl">${esc(state.slotsMessage || 'No hay horarios disponibles para esta fecha. Prueba otro día.')}</p>`
              : `<div class="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  ${state.slots
                    .map(
                      (sl) => `
                    <button type="button" data-time="${esc(sl.start_time)}" class="pick-slot py-2.5 rounded-xl border text-sm font-medium transition ${
                        state.booking.startTime === sl.start_time
                          ? 'bg-ink text-white border-ink'
                          : 'bg-white border-nude/60 hover:border-gold'
                      }">
                      ${esc(sl.start_time)}
                    </button>`
                    )
                    .join('')}
                </div>`
          }
          <div class="flex justify-between pt-2">
            <button id="prev-step-3" class="px-5 py-2.5 rounded-xl border border-nude text-sm">← Atrás</button>
            <button id="next-step-3" ${!state.booking.startTime ? 'disabled' : ''} class="btn-gold px-6 py-3 rounded-xl text-sm font-medium">Continuar →</button>
          </div>
        </div>`
          : ''
      }

      ${
        state.bookingStep === 4
          ? `
        <form id="confirm-booking-form" class="space-y-4 animate-fade-up">
          <h3 class="font-display text-2xl font-semibold">4. Confirma tus datos</h3>
          <div class="bg-cream/60 rounded-2xl p-3.5 text-xs sm:text-sm flex flex-wrap justify-between gap-2 border border-nude/40">
            <span><strong>${esc(selectedService?.name)}</strong> · ${esc(state.booking.date)} a las <strong>${esc(state.booking.startTime)}</strong></span>
            <span class="text-gold font-semibold">$${Number(selectedService?.price || 0).toFixed(2)}</span>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs text-ink/70 mb-1">Nombre completo *</label>
              <input name="clientName" required value="${esc(state.booking.clientName)}" placeholder="Ej. Camila Gómez"
                class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm focus:outline-none focus:border-gold" />
            </div>
            <div>
              <label class="block text-xs text-ink/70 mb-1">Teléfono / WhatsApp *</label>
              <input name="clientPhone" type="tel" required value="${esc(state.booking.clientPhone)}" placeholder="Ej. +57 300 123 4567"
                class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm focus:outline-none focus:border-gold" />
            </div>
          </div>
          <div>
            <label class="block text-xs text-ink/70 mb-1">Correo electrónico (opcional)</label>
            <input name="clientEmail" type="email" value="${esc(state.booking.clientEmail)}" placeholder="camila@email.com"
              class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm focus:outline-none focus:border-gold" />
          </div>
          <div>
            <label class="block text-xs text-ink/70 mb-1">Preferencias o notas (opcional)</label>
            <input name="notes" value="${esc(state.booking.notes)}" placeholder="Ej. Forma almendra, tono nude..."
              class="w-full rounded-xl border border-nude px-4 py-2.5 text-sm focus:outline-none focus:border-gold" />
          </div>
          <div id="turnstile-container" class="pt-1"></div>
          <div class="flex justify-between pt-2">
            <button type="button" id="prev-step-4" class="px-5 py-2.5 rounded-xl border border-nude text-sm">← Atrás</button>
            <button type="submit" id="submit-booking-btn" class="btn-gold px-7 py-3 rounded-xl text-sm font-medium">Confirmar Cita</button>
          </div>
        </form>`
          : ''
      }
    </div>
  `;

  createIcons({ icons });

  // Bindings por paso
  host.querySelectorAll('.pick-service').forEach((btn) => {
    btn.onclick = () => {
      state.booking.serviceId = Number(btn.dataset.svcId);
      renderBookingSection();
    };
  });
  const next1 = host.querySelector('#next-step-1');
  if (next1) next1.onclick = () => { state.bookingStep = 2; renderBookingSection(); };

  host.querySelectorAll('.pick-spec').forEach((btn) => {
    btn.onclick = () => {
      state.booking.specialistId = btn.dataset.specId;
      renderBookingSection();
    };
  });
  const prev2 = host.querySelector('#prev-step-2');
  if (prev2) prev2.onclick = () => { state.bookingStep = 1; renderBookingSection(); };
  const next2 = host.querySelector('#next-step-2');
  if (next2) {
    next2.onclick = () => {
      state.bookingStep = 3;
      fetchSlots();
    };
  }

  const dateInput = host.querySelector('#booking-date-input');
  if (dateInput) {
    dateInput.onchange = (e) => {
      state.booking.date = e.target.value;
      fetchSlots();
    };
  }
  host.querySelectorAll('.pick-slot').forEach((btn) => {
    btn.onclick = () => {
      state.booking.startTime = btn.dataset.time;
      renderBookingSection();
    };
  });
  const prev3 = host.querySelector('#prev-step-3');
  if (prev3) prev3.onclick = () => { state.bookingStep = 2; renderBookingSection(); };
  const next3 = host.querySelector('#next-step-3');
  if (next3) {
    next3.onclick = () => {
      state.bookingStep = 4;
      renderBookingSection();
      setTimeout(mountTurnstile, 50);
    };
  }

  const prev4 = host.querySelector('#prev-step-4');
  if (prev4) prev4.onclick = () => { state.bookingStep = 3; renderBookingSection(); };

  const form4 = host.querySelector('#confirm-booking-form');
  if (form4) {
    form4.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form4);
      state.booking.clientName = fd.get('clientName');
      state.booking.clientPhone = fd.get('clientPhone');
      state.booking.clientEmail = fd.get('clientEmail');
      state.booking.notes = fd.get('notes');

      const submitBtn = host.querySelector('#submit-booking-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Confirmando...';

      try {
        const res = await api.createAppointment({
          serviceId: state.booking.serviceId,
          specialistId: state.booking.specialistId || null,
          date: state.booking.date,
          startTime: state.booking.startTime,
          clientName: state.booking.clientName,
          clientPhone: state.booking.clientPhone,
          clientEmail: state.booking.clientEmail,
          notes: state.booking.notes,
          turnstileToken: state.booking.turnstileToken,
        });
        state.confirmedAppointment = res.appointment;
        showToast('¡Tu cita ha sido reservada!');
        renderBookingSection();
      } catch (err) {
        showToast(err.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Confirmar Cita';
      }
    };
  }
}

function renderPublicApp() {
  const categories = ['Todas', ...new Set(state.services.map((s) => s.category))];
  const filteredServices =
    state.selectedCategory === 'Todas'
      ? state.services
      : state.services.filter((s) => s.category === state.selectedCategory);

  appEl.innerHTML = `
    <!-- Header -->
    <header class="glass-cream sticky top-0 z-40 border-b border-nude/40">
      <div class="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <a href="#inicio" class="flex items-center gap-2.5">
          <img src="/icons/icon.svg" alt="Lucely Nails" class="w-9 h-9 rounded-full shadow-sm" />
          <div>
            <span class="font-display text-lg font-semibold tracking-tight block leading-none">LUCELY NAILS</span>
            <span class="text-[10px] uppercase tracking-[0.22em] text-gold">Uñas siempre bellas</span>
          </div>
        </a>

        <nav class="hidden md:flex items-center gap-7 text-sm font-medium text-ink/80">
          <a href="#servicios" class="hover:text-gold transition">Servicios</a>
          <a href="#especialistas" class="hover:text-gold transition">Equipo</a>
          <a href="#galeria" class="hover:text-gold transition">Galería</a>
          <a href="#mis-citas" class="hover:text-gold transition">Mis Citas & Club</a>
        </nav>

        <div class="flex items-center gap-2">
          <button id="pwa-install-btn" class="${state.deferredPrompt ? '' : 'hidden'} px-3 py-1.5 rounded-full border border-gold text-gold text-xs font-medium flex items-center gap-1">
            <i data-lucide="smartphone" class="w-3.5 h-3.5"></i> Instalar App
          </button>
          <a href="#reservar" class="btn-gold px-4 py-2 rounded-full text-xs sm:text-sm font-medium">
            Reservar Cita
          </a>
        </div>
      </div>
    </header>

    <main class="pb-24 md:pb-12">
      <!-- Hero -->
      <section id="inicio" class="max-w-6xl mx-auto px-4 pt-8 pb-14 md:py-16 grid md:grid-cols-2 gap-8 items-center">
        <div class="space-y-5 animate-fade-up">
          <span class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-rose/40 text-ink text-xs font-medium tracking-wide">
            <i data-lucide="sparkles" class="w-3.5 h-3.5 text-gold"></i> Estudio Exclusivo de Manicura & Spa
          </span>
          <h1 class="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold leading-[1.1] text-ink">
            Uñas siempre <span class="italic text-gold">bellas</span>, pensadas para ti.
          </h1>
          <p class="text-ink/75 text-base sm:text-lg leading-relaxed max-w-lg">
            Agenda tu cita en segundos, elige a tu especialista favorita, recibe recordatorios inteligentes y acumula visitas en nuestro <strong>Club Lucely</strong>.
          </p>
          <div class="flex flex-wrap gap-3 pt-2">
            <a href="#reservar" class="btn-gold px-7 py-3.5 rounded-full text-sm font-medium inline-flex items-center gap-2">
              <i data-lucide="calendar" class="w-4 h-4"></i> Agendar mi Cita
            </a>
            <a href="#mis-citas" class="px-6 py-3.5 rounded-full bg-white border border-nude text-sm font-medium hover:border-gold transition inline-flex items-center gap-2">
              <i data-lucide="award" class="w-4 h-4 text-gold"></i> Ver mis Puntos
            </a>
          </div>
          <div class="grid grid-cols-3 gap-4 pt-4 border-t border-nude/50 max-w-md">
            <div>
              <p class="font-display text-2xl font-semibold">100%</p>
              <p class="text-xs text-ink/60">Esterilización</p>
            </div>
            <div>
              <p class="font-display text-2xl font-semibold">4.9★</p>
              <p class="text-xs text-ink/60">Clientas felices</p>
            </div>
            <div>
              <p class="font-display text-2xl font-semibold">Club</p>
              <p class="text-xs text-ink/60">Premios por visita</p>
            </div>
          </div>
        </div>

        <div class="relative">
          <div class="absolute -inset-4 bg-rose/30 rounded-[2.5rem] -rotate-2"></div>
          <img src="/images/hero-nails.jpg" alt="Manicura de lujo Lucely Nails"
            class="relative w-full h-[380px] sm:h-[460px] object-cover rounded-[2rem] shadow-luxury" />
        </div>
      </section>

      <!-- Catálogo de Servicios -->
      <section id="servicios" class="max-w-6xl mx-auto px-4 py-12">
        <div class="text-center max-w-xl mx-auto mb-8">
          <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Carta de Servicios</span>
          <h2 class="font-display text-3xl sm:text-4xl font-semibold mt-1">Rituales de Belleza</h2>
        </div>

        <div class="flex gap-2 justify-center flex-wrap mb-8">
          ${categories
            .map(
              (cat) => `
            <button data-cat="${esc(cat)}" class="cat-pill px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition ${
                state.selectedCategory === cat
                  ? 'bg-ink text-white'
                  : 'bg-white border border-nude/60 text-ink/75 hover:border-gold'
              }">${esc(cat)}</button>`
            )
            .join('')}
        </div>

        <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          ${filteredServices
            .map(
              (s) => `
            <article class="card-luxury rounded-3xl overflow-hidden flex flex-col">
              <img src="${esc(resolveMediaUrl(s.image_url))}" alt="${esc(s.name)}" class="w-full h-48 object-cover" />
              <div class="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <div class="flex items-center justify-between text-xs text-gold font-medium mb-1">
                    <span>${esc(s.category)}</span>
                    <span>${s.duration_minutes} min</span>
                  </div>
                  <h3 class="font-display text-xl font-semibold">${esc(s.name)}</h3>
                  <p class="text-sm text-ink/70 mt-1.5 leading-relaxed">${esc(s.description)}</p>
                </div>
                <div class="flex items-center justify-between pt-3 border-t border-nude/40">
                  <span class="font-display text-xl font-semibold text-ink">$${Number(s.price).toFixed(2)}</span>
                  <button data-book-svc="${s.id}" class="book-this-svc px-4 py-2 rounded-full bg-cream border border-gold/50 text-xs font-medium hover:bg-gold hover:text-white transition">
                    Reservar →
                  </button>
                </div>
              </div>
            </article>`
            )
            .join('')}
        </div>
      </section>

      <!-- Especialistas -->
      <section id="especialistas" class="max-w-6xl mx-auto px-4 py-12">
        <div class="text-center max-w-xl mx-auto mb-8">
          <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Nuestro Talento</span>
          <h2 class="font-display text-3xl sm:text-4xl font-semibold mt-1">Especialistas</h2>
        </div>
        <div class="grid sm:grid-cols-3 gap-5">
          ${state.specialists
            .map(
              (sp) => `
            <div class="card-luxury rounded-3xl p-6 text-center space-y-3">
              <div class="w-16 h-16 rounded-full bg-rose/40 text-gold font-display text-2xl font-semibold flex items-center justify-center mx-auto">
                ${esc(sp.name.slice(0, 1))}
              </div>
              <div>
                <h3 class="font-display text-xl font-semibold">${esc(sp.name)}</h3>
                <p class="text-xs text-gold font-medium">${esc(sp.role)}</p>
              </div>
              <p class="text-sm text-ink/70">${esc(sp.bio || '')}</p>
            </div>`
            )
            .join('')}
        </div>
      </section>

      <!-- Sistema de Reservas -->
      <section id="reservar" class="max-w-6xl mx-auto px-4 py-12">
        <div class="text-center max-w-xl mx-auto mb-8">
          <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Agenda en Línea</span>
          <h2 class="font-display text-3xl sm:text-4xl font-semibold mt-1">Reserva tu Cita</h2>
        </div>
        <div id="booking-wizard-host"></div>
      </section>

      <!-- Mis Citas & Club Lucely -->
      <section id="mis-citas" class="max-w-4xl mx-auto px-4 py-12">
        <div class="card-luxury rounded-3xl p-6 sm:p-8 space-y-6">
          <div class="text-center">
            <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Portal de Clientas</span>
            <h2 class="font-display text-3xl font-semibold mt-1">Mis Citas & Club Lucely</h2>
            <p class="text-sm text-ink/70 mt-1">Consulta tus reservas activas o revisa tus puntos acumulados.</p>
          </div>

          <form id="lookup-form" class="flex flex-col sm:flex-row gap-3">
            <input name="phone" required placeholder="Tu teléfono / WhatsApp" class="flex-1 rounded-xl border border-nude px-4 py-2.5 text-sm" />
            <input name="code" placeholder="Código (opcional, ej. LN-4829)" class="sm:w-52 rounded-xl border border-nude px-4 py-2.5 text-sm uppercase" />
            <button type="submit" class="btn-gold px-6 py-2.5 rounded-xl text-sm font-medium">Consultar</button>
          </form>

          <div id="lookup-output"></div>
        </div>
      </section>

      <!-- Galería -->
      <section id="galeria" class="max-w-6xl mx-auto px-4 py-12">
        <div class="text-center max-w-xl mx-auto mb-8">
          <span class="text-xs uppercase tracking-[0.2em] text-gold font-semibold">Lookbook</span>
          <h2 class="font-display text-3xl sm:text-4xl font-semibold mt-1">Inspiración Reciente</h2>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          ${state.gallery
            .map(
              (item) => `
            <div class="group relative rounded-2xl overflow-hidden shadow-sm">
              <img src="${esc(resolveMediaUrl(item.image_url))}" alt="${esc(item.title)}" class="w-full h-56 object-cover group-hover:scale-105 transition duration-500" />
              <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/80 to-transparent p-3 text-white">
                <p class="text-xs font-medium">${esc(item.title)}</p>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </section>
    </main>

    <!-- Footer -->
    <footer class="border-t border-nude/50 bg-white/60 py-10 px-4 mb-16 md:mb-0">
      <div class="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-ink/70">
        <div>
          <p class="font-display text-lg font-semibold text-ink">LUCELY NAILS — <span class="italic text-gold">Uñas siempre bellas</span></p>
          <p class="text-xs mt-1">${esc(state.config.settings?.salon_address || '')} · ${esc(state.config.settings?.salon_phone || '')}</p>
        </div>
        <div class="flex items-center gap-4 text-xs">
          <button id="open-push-global" class="hover:text-gold flex items-center gap-1">
            <i data-lucide="bell" class="w-3.5 h-3.5"></i> Activar Alertas
          </button>
          <a href="#/admin" class="hover:text-gold flex items-center gap-1">
            <i data-lucide="lock" class="w-3.5 h-3.5"></i> Administración
          </a>
        </div>
      </div>
    </footer>

    <!-- Mobile Bottom Nav (estilo App Android) -->
    <nav class="md:hidden fixed bottom-0 inset-x-0 glass-cream border-t border-nude/60 z-40 flex justify-around py-2 text-[11px] font-medium">
      <a href="#inicio" class="flex flex-col items-center gap-0.5 text-ink/75"><i data-lucide="home" class="w-5 h-5"></i>Inicio</a>
      <a href="#servicios" class="flex flex-col items-center gap-0.5 text-ink/75"><i data-lucide="sparkles" class="w-5 h-5"></i>Servicios</a>
      <a href="#reservar" class="flex flex-col items-center gap-0.5 text-gold"><i data-lucide="calendar-plus" class="w-5 h-5"></i>Reservar</a>
      <a href="#mis-citas" class="flex flex-col items-center gap-0.5 text-ink/75"><i data-lucide="award" class="w-5 h-5"></i>Club</a>
      <a href="#/admin" class="flex flex-col items-center gap-0.5 text-ink/75"><i data-lucide="settings" class="w-5 h-5"></i>Admin</a>
    </nav>
  `;

  createIcons({ icons });
  renderBookingSection();

  // Event listeners
  appEl.querySelectorAll('.cat-pill').forEach((btn) => {
    btn.onclick = () => {
      state.selectedCategory = btn.dataset.cat;
      renderPublicApp();
    };
  });

  appEl.querySelectorAll('.book-this-svc').forEach((btn) => {
    btn.onclick = () => {
      state.booking.serviceId = Number(btn.dataset.bookSvc);
      state.bookingStep = 2;
      state.confirmedAppointment = null;
      renderBookingSection();
      document.getElementById('reservar').scrollIntoView({ behavior: 'smooth' });
    };
  });

  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) {
    installBtn.onclick = async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      installBtn.classList.add('hidden');
    };
  }

  document.getElementById('open-push-global').onclick = async () => {
    try {
      await subscribeToCloudPush(state.config.vapid_public_key);
      showToast('¡Notificaciones Cloud activadas!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  document.getElementById('lookup-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const phone = fd.get('phone');
    const code = fd.get('code');
    const out = document.getElementById('lookup-output');
    out.innerHTML = '<p class="text-sm text-ink/60">Buscando...</p>';
    try {
      const res = await api.lookupAppointments({ phone, code });
      const threshold = Number(state.config.settings?.loyalty_reward_threshold || 50);
      const pts = res.client?.loyalty_points || 0;
      const pct = Math.min(100, Math.round((pts / threshold) * 100));

      out.innerHTML = `
        <div class="space-y-4 animate-fade-up">
          ${
            res.client
              ? `
            <div class="bg-cream/70 rounded-2xl p-4 border border-gold/40">
              <div class="flex justify-between items-center text-sm mb-2">
                <span class="font-medium">Club Lucely · ${esc(res.client.name)}</span>
                <strong class="text-gold">${pts} / ${threshold} pts</strong>
              </div>
              <div class="w-full h-2.5 bg-white rounded-full overflow-hidden">
                <div class="h-full bg-gold transition-all" style="width: ${pct}%"></div>
              </div>
              <p class="text-xs text-ink/65 mt-2">
                ${pts >= threshold ? '¡Felicidades! Ya puedes canjear tu premio en tu próxima visita.' : `Te faltan ${threshold - pts} puntos para tu servicio de cortesía.`}
              </p>
            </div>`
              : ''
          }
          <div class="space-y-2.5">
            ${
              res.appointments.length === 0
                ? '<p class="text-sm text-ink/60">No encontramos citas registradas para este número.</p>'
                : res.appointments
                    .map(
                      (a) => `
                  <div class="border border-nude/50 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p class="text-xs font-mono text-gold">${esc(a.booking_code)} · ${esc(a.status.toUpperCase())}</p>
                      <p class="font-medium text-sm">${esc(a.service_name)} con ${esc(a.specialist_name || 'Especialista')}</p>
                      <p class="text-xs text-ink/60">${esc(a.appointment_date)} · ${esc(a.start_time)}</p>
                    </div>
                    ${
                      a.status === 'confirmed' || a.status === 'pending'
                        ? `<button data-cancel-code="${esc(a.booking_code)}" data-cancel-phone="${esc(a.client_phone)}" class="cancel-my-appt px-3.5 py-1.5 rounded-xl border border-rose text-xs hover:bg-rose/30">Cancelar Cita</button>`
                        : ''
                    }
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;

      out.querySelectorAll('.cancel-my-appt').forEach((btn) => {
        btn.onclick = async () => {
          await api.cancelAppointment({
            bookingCode: btn.dataset.cancelCode,
            phone: btn.dataset.cancelPhone,
          });
          showToast('Cita cancelada');
          document.getElementById('lookup-form').requestSubmit();
        };
      });
    } catch (err) {
      out.innerHTML = `<p class="text-sm text-rose-700">${esc(err.message)}</p>`;
    }
  };
}

function route() {
  if (window.location.hash.startsWith('#/admin')) {
    renderAdminView(appEl, {
      onExitAdmin: () => {
        window.location.hash = '#inicio';
      },
      showToast,
    });
  } else {
    renderPublicApp();
  }
}

window.addEventListener('hashchange', route);

(async function init() {
  registerServiceWorker();
  initNativeAndroidPush({
    onForegroundMessage: (msg) => showToast(msg),
  }).catch(() => {});
  await loadInitialData();
  route();
})();
