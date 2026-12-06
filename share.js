// Partage avec l'équipe sans serveur : fichier calendrier (.ics) d'un salarié.
const pad = n => String(n).padStart(2, '0');
const stamp = (date, time) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const addDay = d => {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + 1);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
export const icsEscape = v => String(v ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

// Heures « flottantes » (sans fuseau) : le téléphone les affiche à l'heure locale.
export function buildIcs({ employee, shifts, restaurant = 'Restaurant', now = new Date() }) {
  const dtstamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//access-ia.pro//RestoPlanning//FR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEscape(`${restaurant} — ${employee.name}`)}`];
  for (const s of [...shifts].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))) {
    const endDate = s.end <= s.start ? addDay(s.date) : s.date;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsEscape(s.id)}@restoplanning`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${stamp(s.date, s.start)}`,
      `DTEND:${stamp(endDate, s.end)}`,
      `SUMMARY:${icsEscape(`${restaurant} · ${s.role}`)}`,
      `DESCRIPTION:${icsEscape(s.pause ? `Pause ${s.pause} min` : 'Service')}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
