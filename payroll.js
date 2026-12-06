// Calculs de paie indicatifs (heures, majorations, absences, congés) : fonctions pures, testables.
// Aucun taux n'est imposé : seuils et taux sont des paramètres de l'établissement.
import { addDays, day, duration, minutes, monthBounds, weekStart, mealCount } from './core.js';

export const ABSENCE_TYPES = {
  cp: 'Congés payés',
  repos: 'Repos / récupération',
  maladie: 'Arrêt maladie',
  formation: 'Formation',
  familial: 'Événement familial',
  sans_solde: 'Congé sans solde',
  indispo: 'Indisponibilité',
};

export const absenceTypeLabel = type => ABSENCE_TYPES[type] || ABSENCE_TYPES.indispo;

export const DEFAULT_PAYROLL = {
  legalWeeklyHours: 35,
  overtimeThresholds: [39, 43], // HCR : 36e→39e h, 40e→43e h, au-delà
  overtimeRates: [10, 20, 50],
  complementaryRates: [10, 25], // jusqu'à 10 % du contrat, au-delà
  nightStart: '22:00',
  nightEnd: '07:00',
  cpMode: 'ouvrables', // 2,5 jours ouvrables (lun.–sam.) ou 2,08 jours ouvrés (lun.–ven.) par mois
};

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);

export function payrollSettings(settings = {}) {
  const p = settings.payroll || {};
  const th = Array.isArray(p.overtimeThresholds) ? p.overtimeThresholds.map(Number) : DEFAULT_PAYROLL.overtimeThresholds;
  const legal = Math.min(48, Math.max(1, num(p.legalWeeklyHours, DEFAULT_PAYROLL.legalWeeklyHours)));
  const t1 = Math.max(legal, num(th[0], DEFAULT_PAYROLL.overtimeThresholds[0]));
  const t2 = Math.max(t1, num(th[1], DEFAULT_PAYROLL.overtimeThresholds[1]));
  const rates = (arr, def) => def.map((d, i) => Math.min(200, Math.max(0, num(Array.isArray(arr) ? arr[i] : undefined, d))));
  const time = (v, d) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? v : d);
  return {
    legalWeeklyHours: legal,
    overtimeThresholds: [t1, t2],
    overtimeRates: rates(p.overtimeRates, DEFAULT_PAYROLL.overtimeRates),
    complementaryRates: rates(p.complementaryRates, DEFAULT_PAYROLL.complementaryRates),
    nightStart: time(p.nightStart, DEFAULT_PAYROLL.nightStart),
    nightEnd: time(p.nightEnd, DEFAULT_PAYROLL.nightEnd),
    cpMode: p.cpMode === 'ouvres' ? 'ouvres' : 'ouvrables',
  };
}

// ---------- Jours fériés (France métropolitaine) ----------

export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
}

const holidayCache = new Map();
export function frenchHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);
  const easter = easterSunday(year);
  const y = String(year);
  const map = new Map([
    [`${y}-01-01`, 'Jour de l’an'],
    [addDays(easter, 1), 'Lundi de Pâques'],
    [`${y}-05-01`, 'Fête du Travail'],
    [`${y}-05-08`, 'Victoire 1945'],
    [addDays(easter, 39), 'Ascension'],
    [addDays(easter, 50), 'Lundi de Pentecôte'],
    [`${y}-07-14`, 'Fête nationale'],
    [`${y}-08-15`, 'Assomption'],
    [`${y}-11-01`, 'Toussaint'],
    [`${y}-11-11`, 'Armistice 1918'],
    [`${y}-12-25`, 'Noël'],
  ]);
  holidayCache.set(year, map);
  return map;
}

export const holidayName = date => frenchHolidays(Number(String(date).slice(0, 4))).get(date) || '';

export function countLeaveDays(from, toInclusive, mode = 'ouvrables') {
  let n = 0;
  for (let d = from; d <= toInclusive; d = addDays(d, 1)) {
    const wd = day(d);
    if (wd === 0 || (mode === 'ouvres' && wd === 6) || holidayName(d)) continue;
    n += 1;
  }
  return n;
}

// ---------- Minutes travaillées dans une fenêtre de temps ----------

const midnight = d => Date.parse(d + 'T00:00:00Z') / 60000;

export const effectiveShift = s =>
  s.actualStart && s.actualEnd
    ? { ...s, start: s.actualStart, end: s.actualEnd, pause: Number(s.actualPause || 0), pauseStart: '' }
    : s;

// Minutes de travail du service dans [wa, wb[ (minutes absolues), pause déduite au prorata si non positionnée.
export function minutesInWindow(s, wa, wb) {
  const a = midnight(s.date) + minutes(s.start);
  const b = a + duration(s.start, s.end, 0);
  const overlap = Math.max(0, Math.min(b, wb) - Math.max(a, wa));
  if (!overlap) return 0;
  const pause = Number(s.pause || 0);
  if (!pause) return overlap;
  if (s.pauseStart) {
    let p = midnight(s.date) + minutes(s.pauseStart);
    if (p < a) p += 1440;
    return Math.max(0, overlap - Math.max(0, Math.min(wb, p + pause) - Math.max(wa, p)));
  }
  return Math.max(0, overlap - (pause * overlap) / (b - a));
}

function nightMinutes(s, from, to, cfg) {
  const ns = minutes(cfg.nightStart);
  let len = minutes(cfg.nightEnd) - ns;
  if (len <= 0) len += 1440;
  const lo = midnight(from);
  const hi = midnight(to);
  let total = 0;
  for (const off of [-1, 0, 1]) {
    const start = midnight(s.date) + off * 1440 + ns;
    total += minutesInWindow(s, Math.max(lo, start), Math.min(hi, start + len));
  }
  return total;
}

function dayFilteredMinutes(s, from, to, keep) {
  let total = 0;
  for (const off of [0, 1]) {
    const d = addDays(s.date, off);
    if (d < from || d >= to || !keep(d)) continue;
    total += minutesInWindow(s, midnight(d), midnight(d) + 1440);
  }
  return total;
}

// ---------- Heures supplémentaires / complémentaires ----------

export function splitWeeklyExtra(workedMinutes, employee = {}, cfg = payrollSettings()) {
  const contract = Number(employee.contractHours) || 0;
  const tiers = [0, 0, 0];
  if (employee.contractType === 'extra' || !contract) return { kind: 'none', tiers };
  const h = workedMinutes / 60;
  if (contract < cfg.legalWeeklyHours) {
    const extra = Math.max(0, h - contract);
    const first = Math.min(extra, contract * 0.1);
    return { kind: 'complementary', tiers: [first * 60, (extra - first) * 60, 0] };
  }
  const [t1, t2] = cfg.overtimeThresholds;
  const legal = cfg.legalWeeklyHours;
  tiers[0] = Math.max(0, Math.min(h, t1) - legal) * 60;
  tiers[1] = Math.max(0, Math.min(h, t2) - t1) * 60;
  tiers[2] = Math.max(0, h - t2) * 60;
  return { kind: 'overtime', tiers };
}

// ---------- Congés payés ----------

export function cpBalance(employee = {}, absences = [], asOf, settings = {}) {
  const cfg = payrollSettings(settings);
  if (!employee.cpStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(employee.cpStartDate) || asOf < employee.cpStartDate) return null;
  const rate = cfg.cpMode === 'ouvres' ? 25 / 12 : 2.5;
  const [y0, m0] = employee.cpStartDate.split('-').map(Number);
  const [y1, m1, d1] = asOf.split('-').map(Number);
  const startDay = Number(employee.cpStartDate.slice(8, 10));
  let months = (y1 - y0) * 12 + (m1 - m0);
  if (d1 < startDay) months -= 1;
  months = Math.max(0, months);
  const taken = absences
    .filter(a => a.employeeId === employee.id && (a.type || 'indispo') === 'cp' && a.end >= employee.cpStartDate && a.start <= asOf)
    .reduce((n, a) => n + countLeaveDays(a.start < employee.cpStartDate ? employee.cpStartDate : a.start, a.end > asOf ? asOf : a.end, cfg.cpMode), 0);
  const start = Number(employee.cpStartBalance) || 0;
  const acquired = Math.round(months * rate * 100) / 100;
  return { start, acquired, taken, remaining: Math.round((start + acquired - taken) * 100) / 100, mode: cfg.cpMode };
}

// ---------- Synthèse mensuelle par salarié ----------

export function payrollBreakdown(state, employee, month) {
  const cfg = payrollSettings(state.settings);
  const [from, to] = monthBounds(month);
  const lastDay = addDays(to, -1);
  const own = (state.shifts || []).filter(s => s.employeeId === employee.id).map(effectiveShift);
  const lo = midnight(from);
  const hi = midnight(to);
  let worked = 0;
  let night = 0;
  let sunday = 0;
  let holiday = 0;
  let meals = 0;
  const holidaysWorked = new Set();
  for (const s of own) {
    const w = minutesInWindow(s, lo, hi);
    if (!w) continue;
    worked += w;
    night += nightMinutes(s, from, to, cfg);
    sunday += dayFilteredMinutes(s, from, to, d => day(d) === 0);
    holiday += dayFilteredMinutes(s, from, to, d => {
      const hit = Boolean(holidayName(d));
      if (hit && minutesInWindow(s, midnight(d), midnight(d) + 1440) > 0) holidaysWorked.add(d);
      return hit;
    });
    if (s.date >= from && s.date < to) meals += mealCount(s);
  }
  // Semaines (lundi→dimanche) rattachées au mois de leur dimanche
  const extra = { kind: 'none', tiers: [0, 0, 0] };
  for (let w = weekStart(from); w < to; w = addDays(w, 7)) {
    const sun = addDays(w, 6);
    if (sun < from || sun >= to) continue;
    const end = addDays(w, 7);
    const weekMin = own.filter(s => s.date >= w && s.date < end).reduce((a, s) => a + duration(s.start, s.end, s.pause), 0);
    const split = splitWeeklyExtra(weekMin, employee, cfg);
    if (split.kind !== 'none') extra.kind = split.kind;
    split.tiers.forEach((v, i) => (extra.tiers[i] += v));
  }
  const absenceDays = {};
  for (const a of state.absences || []) {
    if (a.employeeId !== employee.id || a.end < from || a.start > lastDay) continue;
    const s = a.start < from ? from : a.start;
    const e = a.end > lastDay ? lastDay : a.end;
    const type = ABSENCE_TYPES[a.type] ? a.type : 'indispo';
    const n = type === 'cp' ? countLeaveDays(s, e, cfg.cpMode) : Math.round((Date.parse(e) - Date.parse(s)) / 864e5) + 1;
    absenceDays[type] = (absenceDays[type] || 0) + n;
  }
  return {
    worked: Math.round(worked),
    night: Math.round(night),
    sunday: Math.round(sunday),
    holiday: Math.round(holiday),
    holidaysWorked: holidaysWorked.size,
    meals,
    extraKind: extra.kind,
    extraTiers: extra.tiers.map(Math.round),
    absenceDays,
    cp: cpBalance(employee, state.absences || [], lastDay, state.settings),
  };
}
