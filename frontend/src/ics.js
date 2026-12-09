export function downloadAppointmentICS(appointment) {
  const dateClean = appointment.appointment_date.replace(/-/g, '');
  const startClean = appointment.start_time.replace(':', '') + '00';
  const endClean = appointment.end_time.replace(':', '') + '00';

  const icsContent = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lucely Nails//Reservas//ES',
    'BEGIN:VEVENT',
    `UID:${appointment.booking_code}@lucelynails.com`,
    `DTSTAMP:${dateClean}T${startClean}`,
    `DTSTART:${dateClean}T${startClean}`,
    `DTEND:${dateClean}T${endClean}`,
    `SUMMARY:Cita Lucely Nails — ${appointment.service_name}`,
    `DESCRIPTION:Código: ${appointment.booking_code}\\nEspecialista: ${appointment.specialist_name}\\nLucely Nails — Uñas siempre bellas.`,
    'LOCATION:Lucely Nails Studio',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cita-${appointment.booking_code}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
