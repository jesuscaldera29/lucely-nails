// Motor de disponibilidad de citas en tiempo real para Lucely Nails

export function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

export async function getAvailableSlots(db, { date, serviceId, specialistId = null, intervalMinutes = 30 }) {
  const service = await db
    .prepare('SELECT id, duration_minutes, price, name FROM services WHERE id = ? AND is_active = 1')
    .bind(serviceId)
    .first();

  if (!service) {
    return { error: 'Servicio no encontrado o inactivo', slots: [] };
  }

  const duration = service.duration_minutes;
  const dateObj = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(dateObj.getTime())) {
    return { error: 'Fecha inválida', slots: [] };
  }
  const dayOfWeek = dateObj.getUTCDay(); // 0=Dom..6=Sáb

  let specialistsQuery = 'SELECT * FROM specialists WHERE is_active = 1';
  const params = [];
  if (specialistId) {
    specialistsQuery += ' AND id = ?';
    params.push(specialistId);
  }
  const { results: specialists } = await db.prepare(specialistsQuery).bind(...params).all();

  // Filtrar especialistas que trabajan ese día
  const workingSpecialists = specialists.filter((sp) => {
    try {
      const days = JSON.parse(sp.work_days || '[]');
      return days.includes(dayOfWeek);
    } catch {
      return false;
    }
  });

  if (workingSpecialists.length === 0) {
    return { service, slots: [], message: 'No hay especialistas disponibles en esta fecha.' };
  }

  // Obtener citas existentes y bloqueos del día
  const { results: existingAppointments } = await db
    .prepare(
      `SELECT specialist_id, start_time, end_time FROM appointments
       WHERE appointment_date = ? AND status IN ('pending', 'confirmed', 'completed')`
    )
    .bind(date)
    .all();

  const { results: blockedSlots } = await db
    .prepare('SELECT specialist_id, start_time, end_time FROM blocked_slots WHERE blocked_date = ?')
    .bind(date)
    .all();

  // Bloqueo general del salón todo el día
  const salonFullDayBlocked = blockedSlots.some(
    (b) => b.specialist_id === null && (!b.start_time || !b.end_time)
  );
  if (salonFullDayBlocked) {
    return { service, slots: [], message: 'El estudio permanece cerrado en esta fecha.' };
  }

  // Calcular rango horario global
  let minStart = 24 * 60;
  let maxEnd = 0;
  for (const sp of workingSpecialists) {
    minStart = Math.min(minStart, timeToMinutes(sp.start_hour));
    maxEnd = Math.max(maxEnd, timeToMinutes(sp.end_hour));
  }

  const slots = [];
  for (let t = minStart; t + duration <= maxEnd; t += intervalMinutes) {
    const slotEnd = t + duration;
    const freeSpecialistIds = [];

    for (const sp of workingSpecialists) {
      const spStart = timeToMinutes(sp.start_hour);
      const spEnd = timeToMinutes(sp.end_hour);
      if (t < spStart || slotEnd > spEnd) continue;

      const spBlocked = blockedSlots.some((b) => {
        if (b.specialist_id !== null && b.specialist_id !== sp.id) return false;
        if (!b.start_time || !b.end_time) return true;
        return overlaps(t, slotEnd, timeToMinutes(b.start_time), timeToMinutes(b.end_time));
      });
      if (spBlocked) continue;

      const hasConflict = existingAppointments.some(
        (appt) =>
          appt.specialist_id === sp.id &&
          overlaps(t, slotEnd, timeToMinutes(appt.start_time), timeToMinutes(appt.end_time))
      );
      if (!hasConflict) {
        freeSpecialistIds.push(sp.id);
      }
    }

    if (freeSpecialistIds.length > 0) {
      slots.push({
        start_time: minutesToTime(t),
        end_time: minutesToTime(slotEnd),
        available_specialists: freeSpecialistIds,
      });
    }
  }

  return { service, slots };
}
