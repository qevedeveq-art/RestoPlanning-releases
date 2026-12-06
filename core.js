export const day = d => new Date(d + 'T12:00:00').getDay();

export const addDays = (d, n) => {
  const x = new Date(d + 'T12:00:00');
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(
    x.getDate()
  ).padStart(2, '0')}`;
};

export const minutes = t => {
  const [h, m] = String(t || '00:00')
    .split(':')
    .map(Number);
  return h * 60 + m;
};

export const duration = (start, end, pause = 0) => {
  let n = minutes(end) - minutes(start);
  if (n <= 0) n += 1440;
  return Math.max(0, n - Number(pause || 0));
};

export function reconcileShift(shift) {
  const plannedMinutes = duration(shift.start, shift.end, shift.pause);
  const hasActual = Boolean(shift.actualStart && shift.actualEnd);
  const actualMinutes = hasActual ? duration(shift.actualStart, shift.actualEnd, shift.actualPause) : null;
  return { plannedMinutes, actualMinutes, deltaMinutes: hasActual ? actualMinutes - plannedMinutes : null,
    verified: hasActual && Boolean(shift.actualVerified) };
}

export function reconciliationCategory(shift, today, now = new Date()) {
  const result = reconcileShift(shift);
  if (result.actualMinutes === null && (shift.date > today || (shift.date === today && !hasShiftEnded(shift, now)))) return 'future';
  if (result.actualMinutes === null) return 'missing';
  if (!result.verified) return 'unverified';
  if (result.deltaMinutes !== 0) return 'difference';
  return 'verified';
}

export function hasShiftEnded(shift, now = new Date()) {
  if (!shift?.date || !shift.start || !shift.end || shift.start === shift.end) return false;
  const endDate = minutes(shift.end) <= minutes(shift.start) ? addDays(shift.date, 1) : shift.date;
  const end = new Date(`${endDate}T${shift.end}:00`).getTime();
  return Number.isFinite(end) && end <= now.getTime();
}

export function publicationChanges(before = [], after = []) {
  const planned = s => JSON.stringify([s.employeeId, s.date, s.role, s.start, s.end, Number(s.pause || 0), s.pauseStart || '']);
  const old = new Map(before.map(s => [s.id, s]));
  const current = new Map(after.map(s => [s.id, s]));
  return [
    ...after.filter(s => !old.has(s.id)).map(shift => ({ type: 'Ajout', shift })),
    ...before.filter(s => !current.has(s.id)).map(shift => ({ type: 'Suppression', shift })),
    ...after.filter(s => old.has(s.id) && planned(old.get(s.id)) !== planned(s)).map(shift => ({ type: 'Modification', shift })),
  ];
}

const midnight = d => Date.parse(d + 'T00:00:00Z') / 60000;

export const bounds = s => {
  const a = midnight(s.date) + minutes(s.start);
  return [a, a + duration(s.start, s.end, 0)];
};

export function workIntervals(s) {
  const [a, b] = bounds(s);
  const p = Number(s.pause || 0);
  if (!p || !s.pauseStart) return [[a, b]];
  let start = midnight(s.date) + minutes(s.pauseStart);
  if (start < a) start += 1440;
  return start >= a && start + p <= b
    ? [
        [a, start],
        [start + p, b],
      ].filter(([x, y]) => y > x)
    : [[a, b]];
}

export function periodMinutes(s, from, to) {
  const a = midnight(from);
  const b = midnight(to);
  const [start, end] = bounds(s);
  let total = Math.max(0, Math.min(b, end) - Math.max(a, start));
  if (s.pauseStart) {
    let p = midnight(s.date) + minutes(s.pauseStart);
    if (p < start) p += 1440;
    total -= Math.max(0, Math.min(b, p + Number(s.pause || 0)) - Math.max(a, p));
  } else if (s.pause) {
    const raw = end - start;
    if (raw > 0) {
      total -= (Number(s.pause) * Math.max(0, Math.min(b, end) - Math.max(a, start))) / raw;
    }
  }
  return Math.max(0, total);
}

export const weekStart = date => addDays(date, -((day(date) + 6) % 7));

export function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    if (sorted[i][0] <= prev[1]) {
      prev[1] = Math.max(prev[1], sorted[i][1]);
    } else {
      merged.push([sorted[i][0], sorted[i][1]]);
    }
  }
  return merged;
}

function employeeAvailabilityIntervals(employee, refDate) {
  const raw = [];
  for (const offset of [-1, 0, 1]) {
    const d = addDays(refDate, offset);
    const base = midnight(d);
    const slots = employee.availability?.[day(d)] || [];
    for (const p of slots) {
      if (!p?.start || !p?.end) continue;
      const s = base + minutes(p.start);
      const e = base + minutes(p.end) + (minutes(p.end) <= minutes(p.start) ? 1440 : 0);
      raw.push([s, e]);
    }
  }
  return mergeIntervals(raw);
}

export function isDayAvailable(employee, date, absences = [], settings = {}) {
  if (!employee?.active) return { available: false, reason: 'inactive' };
  if ((settings.closures || []).some(c => c.date === date)) {
    return { available: false, reason: 'closure' };
  }
  if (absences.some(a => a.employeeId === employee.id && a.start <= date && a.end >= date)) {
    return { available: false, reason: 'absence' };
  }
  const slots = employee.availability?.[day(date)] || [];
  if (!slots.length) return { available: false, reason: 'unavailable' };
  return { available: true, reason: null };
}

export function isLunchShift(start, end) {
  const s = minutes(start);
  let e = minutes(end);
  if (e <= s) e += 1440;
  // Un service est considéré "Midi" s'il débute avant 15h30 et couvre au moins 45 min entre 11h00 et 15h00
  if (s >= 15 * 60 + 30) return false;
  const overlapNoon = Math.min(e, 15 * 60) - Math.max(s, 11 * 60);
  return overlapNoon >= 45;
}

export function defaultShiftBreak(start, end, settings = {}, existingDayShifts = []) {
  if (isLunchShift(start, end)) {
    const alreadyHasLunchBreak = existingDayShifts.some(
      x => isLunchShift(x.start, x.end) && Number(x.pause || 0) > 0
    );
    if (alreadyHasLunchBreak) return 0;
    return Number(settings.lunchBreakMinutes ?? 30);
  }
  return Number(settings.dinnerBreakMinutes ?? 0);
}

export function monthBounds(monthStr) {
  const from = `${monthStr}-01`;
  const d = new Date(from + 'T12:00:00');
  d.setMonth(d.getMonth() + 1);
  const to = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
  return [from, to];
}

export function monthHoursSummary(shifts, employeeId, monthStr) {
  const [from, to] = monthBounds(monthStr);
  let plannedMinutes = 0;
  let actualMinutes = 0;
  let effectiveMinutes = 0;
  for (const s of shifts) {
    if (s.employeeId !== employeeId) continue;
    const pMin = periodMinutes(s, from, to);
    plannedMinutes += pMin;
    if (s.actualStart && s.actualEnd) {
      const aMin = periodMinutes(
        { ...s, start: s.actualStart, end: s.actualEnd, pause: s.actualPause, pauseStart: '' },
        from,
        to
      );
      actualMinutes += aMin;
      effectiveMinutes += aMin;
    } else {
      effectiveMinutes += pMin;
    }
  }
  return {
    from,
    to,
    plannedMinutes: Math.round(plannedMinutes),
    actualMinutes: Math.round(actualMinutes),
    effectiveMinutes: Math.round(effectiveMinutes),
  };
}

export function mealCount(s) {
  const work = duration(s.start, s.end, s.pause);
  if (work < 60) return 0;
  const base = midnight(s.date);
  const [a, b] = bounds(s);
  let meals = 0;
  for (const offset of [0, 1]) {
    const dayBase = base + offset * 1440;
    const lunchOverlap = Math.min(b, dayBase + 14 * 60 + 30) - Math.max(a, dayBase + 11 * 60 + 30);
    const dinnerOverlap = Math.min(b, dayBase + 22 * 60) - Math.max(a, dayBase + 18 * 60 + 30);
    if (lunchOverlap >= 45) meals += 1;
    if (dinnerOverlap >= 45) meals += 1;
  }
  return Math.min(2, meals);
}

function touchesNightWindow(a, b, refDate) {
  const base = midnight(refDate);
  for (const offset of [-1, 0, 1]) {
    const nightStart = base + offset * 1440 + 22 * 60;
    const nightEnd = nightStart + 8 * 60; // 22:00 -> 06:00
    if (a < nightEnd && b > nightStart) return true;
  }
  return false;
}

export const HARD_ISSUES = new Set([
  'Employé introuvable',
  'Employé désactivé',
  'Poste non maîtrisé',
  'Absence ou indisponibilité',
  'Hors disponibilités',
  'Chevauchement de services',
  'Jour de fermeture exceptionnelle',
]);

export const isHardIssue = message => HARD_ISSUES.has(message);

// En l'absence d'âge pour un ancien apprenti, conserver les paramètres prudents.
export function usesMinorRules(employee = {}) {
  return employee.ageGroup === 'minor' ||
    (employee.ageGroup !== 'adult' && employee.contractType === 'apprentice');
}

export function hcrDefaultMaxDailyHours(employee = {}) {
  if (usesMinorRules(employee)) return 8;
  const roles = Array.isArray(employee?.roles) ? employee.roles : [];
  const isCuisineOnly =
    roles.length > 0 && roles.every(r => String(r).toLowerCase().includes('cuisine'));
  return isCuisineOnly ? 11 : 11.5;
}

export function checkShift(s, employee, shifts, absences, settings = {}) {
  const issues = [];
  if (!employee) return ['Employé introuvable'];
  if (!employee.active) issues.push('Employé désactivé');
  if (!employee.roles.includes(s.role)) issues.push('Poste non maîtrisé');

  const [a, b] = bounds(s);
  const rawMinutes = b - a;
  const netMinutes = duration(s.start, s.end, s.pause);
  const lastDate = addDays(s.date, Math.floor((minutes(s.start) + rawMinutes - 1) / 1440));

  if ((settings.closures || []).some(c => c.date >= s.date && c.date <= lastDate)) {
    issues.push('Jour de fermeture exceptionnelle');
  }

  if (absences.some(x => x.employeeId === s.employeeId && x.start <= lastDate && x.end >= s.date)) {
    issues.push('Absence ou indisponibilité');
  }

  if (employee.availability) {
    const mergedAvail = employeeAvailabilityIntervals(employee, s.date);
    if (!mergedAvail.some(([avStart, avEnd]) => a >= avStart && b <= avEnd)) {
      issues.push('Hors disponibilités');
    }
  }

  if (Array.isArray(settings.opening) && settings.opening.length > 0) {
    const margin = 90; // 1h30 de tolérance mise en place / clôture
    const openIntervals = [];
    for (const offset of [-1, 0, 1]) {
      const d = addDays(s.date, offset);
      const base = midnight(d);
      for (const o of settings.opening.filter(x => x.weekday === day(d))) {
        const os = base + minutes(o.start) - margin;
        const oe =
          base + minutes(o.end) + (minutes(o.end) <= minutes(o.start) ? 1440 : 0) + margin;
        openIntervals.push([os, oe]);
      }
    }
    const mergedOpen = mergeIntervals(openIntervals);
    if (!mergedOpen.some(([os, oe]) => a >= os && b <= oe)) {
      issues.push('Hors horaires d’ouverture du restaurant');
    }
  }

  const isApprentice = usesMinorRules(employee);
  const other = shifts.filter(x => x.employeeId === s.employeeId && x.id !== s.id);
  const all = [...other, s];
  const minRestHours = Math.max(Number(settings.minRestHours ?? 11), isApprentice ? 12 : 0);
  const rest = minRestHours * 60;

  if (
    other.some(x => {
      const [c, d] = bounds(x);
      return a < d && c < b;
    })
  ) {
    issues.push('Chevauchement de services');
  }

  // Ne signale le manque de repos quotidien que sur le service qui reprend trop tôt (d <= a),
  // afin de ne pas marquer en erreur le service de la veille.
  if (
    other.some(x => {
      const [, d] = bounds(x);
      return x.date !== s.date && d <= a && a - d < rest;
    })
  ) {
    issues.push('Repos entre services insuffisant');
  }

  // Coupures et amplitude sur la même journée de service (s.date)
  const sameDayShifts = all.filter(x => x.date === s.date);
  if (sameDayShifts.length > 2) {
    issues.push('Plus d’une coupure sur la journée');
  }
  if (sameDayShifts.length === 2 && netMinutes < 120) {
    issues.push('Séquence de coupure inférieure à 2 h');
  }
  if (sameDayShifts.length >= 2) {
    const dayBounds = sameDayShifts.map(bounds);
    const earliest = Math.min(...dayBounds.map(x => x[0]));
    const latest = Math.max(...dayBounds.map(x => x[1]));
    const maxAmp = Number(settings.maxAmplitudeHours ?? 13) * 60;
    if (latest - earliest > maxAmp) {
      issues.push('Amplitude journalière dépassée');
    }
  }

  // Durée maximale journalière HCR évaluée par journée de service (sans reporter 00:00–02:00 sur J+1) :
  // 11h30 Salle/Bar/Plonge, 11h00 Cuisine, 8h00 Apprenti/Mineur.
  const defaultMaxDaily = hcrDefaultMaxDailyHours(employee);
  const maxDailyHours = isApprentice
    ? Math.min(Number(employee.maxDaily ?? 8), 8)
    : Number(employee.maxDaily ?? defaultMaxDaily);
  const sameDayMinutes = sameDayShifts.reduce(
    (v, x) => v + duration(x.start, x.end, x.pause),
    0
  );
  if (sameDayMinutes > maxDailyHours * 60) {
    issues.push('Limite journalière dépassée');
  }

  // Durée maximale hebdomadaire absolue HCR (48h, ou 35h apprenti) évaluée sur la semaine de service
  const maxWeeklyHours = isApprentice
    ? Math.min(Number(employee.maxWeekly ?? 35), 35)
    : Number(employee.maxWeekly ?? 48);
  for (const w of new Set([weekStart(s.date), weekStart(lastDate)])) {
    const total = all.reduce((v, x) => v + periodMinutes(x, w, addDays(w, 7)), 0);
    if (total > maxWeeklyHours * 60) {
      issues.push('Limite hebdomadaire dépassée');
      break;
    }
  }

  // Vérification indicative du repos continu dans la semaine civile ; les accords
  // et les services hors période peuvent modifier l'analyse juridique.
  const weeklyFrom = midnight(weekStart(s.date));
  const weeklyTo = weeklyFrom + 7 * 1440;
  const occupied = mergeIntervals(all.map(bounds).filter(([start, end]) => start < weeklyTo && end > weeklyFrom)
    .map(([start, end]) => [Math.max(start, weeklyFrom), Math.min(end, weeklyTo)]));
  let cursor = weeklyFrom;
  let longestRest = 0;
  for (const [start, end] of occupied) {
    longestRest = Math.max(longestRest, start - cursor);
    cursor = Math.max(cursor, end);
  }
  longestRest = Math.max(longestRest, weeklyTo - cursor);
  if (longestRest < 35 * 60) issues.push('Repos hebdomadaire continu à vérifier');

  // Repos hebdomadaire obligatoire : max 6 journées de service consécutives
  // (un service du soir finissant à 02:00 ne transforme pas le jour de repos suivant en jour travaillé)
  const workedServiceDays = new Set(all.map(x => x.date));
  for (let offset = -6; offset <= 0; offset++) {
    const winStart = addDays(s.date, offset);
    let consecutive = 0;
    for (let k = 0; k < 7; k++) {
      if (workedServiceDays.has(addDays(winStart, k))) consecutive++;
    }
    if (consecutive >= 7) {
      issues.push('Repos hebdomadaire manquant (7 jours consécutifs)');
      break;
    }
  }

  const pauseThreshold = isApprentice ? 270 : 360;
  const minPause = isApprentice ? 30 : 20;
  if (rawMinutes >= pauseThreshold && Number(s.pause || 0) < minPause) {
    issues.push(isApprentice ? 'Pause jeune travailleur à vérifier (30 min)' : 'Pause légale insuffisante (20 min min.)');
  } else if (rawMinutes >= pauseThreshold && !s.pauseStart) {
    issues.push('Horaire de pause à vérifier');
  }
  if (
    s.pauseStart &&
    Number(s.pause || 0) >= minPause &&
    workIntervals(s).some(([start, end]) => end - start > pauseThreshold)
  ) {
    issues.push(isApprentice ? 'Pause jeune travailleur à vérifier (30 min)' : 'Pause légale insuffisante (20 min min.)');
  }

  // Des services voisins ne constituent une pause que si l'interruption est
  // suffisamment longue. Les pauses sans horaire restent impossibles à situer.
  const intervals = mergeIntervals(all.flatMap(workIntervals));
  const groups = [];
  for (const [start, end] of intervals) {
    const previous = groups[groups.length - 1];
    if (previous && start - previous.end < minPause) {
      previous.work += end - start;
      previous.end = end;
    } else {
      groups.push({ start, end, work: end - start });
    }
  }
  const exceedsAcrossServices = groups.some(group =>
    group.work > pauseThreshold && group.start < b && group.end > a &&
    other.some(x => {
      const [start, end] = bounds(x);
      return start < group.end && end > group.start;
    })
  );
  if (exceedsAcrossServices) {
    const uncertain = all.some(x => {
      const [start, end] = bounds(x);
      return Number(x.pause || 0) > 0 && !x.pauseStart &&
        groups.some(group => group.work > pauseThreshold && group.start < b && group.end > a && start < group.end && end > group.start);
    });
    const message = uncertain ? 'Horaire de pause à vérifier' :
      isApprentice ? 'Pause jeune travailleur à vérifier (30 min)' : 'Pause légale insuffisante (20 min min.)';
    if (!issues.includes(message)) issues.push(message);
  }

  if (isApprentice && touchesNightWindow(a, b, s.date)) {
    issues.push('Travail de nuit réglementé (apprenti/mineur)');
  }

  return issues;
}

// Besoins habituels (par jour de semaine) + renforts d'événements datés.
export function requirementsFor(state) {
  const extra = (state.events || [])
    .filter(ev => ev && ev.date && ev.role && Number(ev.count) > 0 && ev.start && ev.end)
    .map(ev => ({ id: `ev-${ev.id}`, date: ev.date, role: ev.role, start: ev.start, end: ev.end, count: Number(ev.count) }));
  return [...(state.requirements || []), ...extra];
}

export function coverage(requirements, shifts, date, settings = {}) {
  const results = [];
  if ((settings.closures || []).some(c => c.date === date)) return results;
  const base = midnight(date);
  for (const r of requirements.filter(x => (x.date ? x.date === date : x.weekday === day(date)))) {
    const rs = base + minutes(r.start);
    const re = base + minutes(r.end) + (minutes(r.end) <= minutes(r.start) ? 1440 : 0);
    const relevant = shifts
      .filter(s => s.role === r.role)
      .flatMap(workIntervals)
      .filter(([a, b]) => a < re && b > rs);
    const points = [...new Set([rs, re, ...relevant.flat().filter(x => x > rs && x < re)])].sort(
      (a, b) => a - b
    );
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const count = relevant.filter(([x, y]) => x <= a && y >= b).length;
      const missing = Math.max(0, r.count - count);
      if (missing) {
        results.push({ date, role: r.role, start: a - base, end: b - base, missing });
      }
    }
  }
  return results;
}

export function generate(state, week, { date = null, variant = 0, objective = 'balance' } = {}) {
  const shifts = [...state.shifts];
  const added = [];
  const gaps = [];
  const fmt = m =>
    `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(
      ((m % 60) + 60) % 60
    ).padStart(2, '0')}`;

  for (let i = 0; i < (date ? 1 : 7); i++) {
    const currentDate = date || addDays(week, i);
    for (const req of requirementsFor(state).filter(r => (r.date ? r.date === currentDate : r.weekday === day(currentDate)))) {
      const missing = coverage([req], shifts, currentDate, state.settings);
      for (const gap of missing) {
        const dayOffset = Math.floor(gap.start / 1440);
        const shiftDate = addDays(currentDate, dayOffset);
        const startStr = fmt(gap.start);
        const endStr = fmt(gap.end);
        const rawGapMinutes = gap.end - gap.start;

        for (let n = 0; n < gap.missing; n++) {
          const candidates = state.employees
            .filter(e => e.active)
            .map(e => {
              const empDayShifts = shifts.filter(
                x => x.employeeId === e.id && x.date === shiftDate
              );
              const autoPause = defaultShiftBreak(
                startStr,
                endStr,
                state.settings,
                empDayShifts
              );
              // Les pauses en restauration ne sont pas à heures fixes (pauseStart vide)
              const s = {
                id: crypto.randomUUID(),
                employeeId: e.id,
                date: shiftDate,
                start: startStr,
                end: endStr,
                pause: autoPause,
                pauseStart: '',
                role: req.role,
              };
              const issues = checkShift(s, e, shifts, state.absences, state.settings);
              const hours = shifts
                .filter(x => x.employeeId === e.id)
                .reduce((v, x) => v + periodMinutes(x, week, addDays(week, 7)), 0);
              const isExtra = e.contractType === 'extra' || Number(e.contractHours || 0) === 0;
              const contract = isExtra ? 35 * 60 : Number(e.contractHours) * 60;
              const countSameDay = shifts.filter(
                x => x.employeeId === e.id && x.date === shiftDate
              ).length;
              const softPenalty = issues.filter(msg => !HARD_ISSUES.has(msg)).length * 2;
              let baseScore;
              if (isExtra) {
                const extraBias = objective === 'minimize-extras' ? 1.8 : 1.05;
                baseScore = extraBias + hours / contract;
              } else {
                const nextHours = hours + duration(s.start, s.end, s.pause);
                baseScore = hours / contract + (nextHours > contract ? 1.2 : 0);
              }
              const cutAdjustment = objective === 'limit-cuts' && countSameDay ? -0.25 : 0;
              return {
                e,
                s,
                issues,
                hours,
                score: baseScore + cutAdjustment + softPenalty,
              };
            })
            .filter(x => !x.issues.some(issue => HARD_ISSUES.has(issue)))
            .sort(
              (a, b) =>
                a.score - b.score ||
                ((state.employees.indexOf(a.e) - variant + state.employees.length) %
                  state.employees.length) -
                  ((state.employees.indexOf(b.e) - variant + state.employees.length) %
                    state.employees.length)
            );

          if (candidates.length) {
            shifts.push(candidates[0].s);
            added.push(candidates[0].s);
          }
        }
      }
    }
    gaps.push(...coverage(requirementsFor(state), shifts, currentDate, state.settings));
  }

  const warnings = added.flatMap(s =>
    checkShift(
      s,
      state.employees.find(e => e.id === s.employeeId),
      shifts,
      state.absences,
      state.settings
    ).map(message => ({ shiftId: s.id, message }))
  );

  return { added, gaps, warnings };
}

export function generateScenarios(
  state,
  week,
  { date = null, count = 3, objective = 'balance' } = {}
) {
  const scenarios = [];
  const seen = new Set();
  const attempts = Math.max(3, state.employees.length * 2);
  for (let variant = 0; variant < attempts && scenarios.length < count; variant++) {
    const result = generate(state, week, { date, variant, objective });
    const key = JSON.stringify(
      result.added
        .map(({ employeeId, date: d, start, end, role }) => [employeeId, d, start, end, role])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    );
    if (!seen.has(key)) {
      seen.add(key);
      scenarios.push(result);
    }
  }
  return scenarios;
}

function formatHoursShort(min) {
  const rounded = Math.round(min);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

function employeeWeekCapacity(e, week, absences = [], settings = {}) {
  const isApprentice = usesMinorRules(e);
  const isPartTime = e.contractType === 'parttime';
  const isExtra = e.contractType === 'extra' || Number(e.contractHours || 0) === 0;
  const hcrMaxDaily = hcrDefaultMaxDailyHours(e);
  const maxDailyMin =
    (isApprentice
      ? Math.min(Number(e.maxDaily ?? 8), 8)
      : Math.min(Number(e.maxDaily ?? hcrMaxDaily), 12)) * 60;
  const closures = new Set((settings.closures || []).map(c => c.date));

  const dailyAvail = [];
  const dailyMap = new Map();
  for (let i = 0; i < 7; i++) {
    const d = addDays(week, i);
    if (closures.has(d)) continue;
    if (absences.some(a => a.employeeId === e.id && a.start <= d && a.end >= d)) continue;
    if (!e.availability) {
      dailyAvail.push(maxDailyMin);
      dailyMap.set(d, maxDailyMin);
      continue;
    }
    const slots = e.availability[day(d)] || [];
    if (!slots.length) continue;
    const base = midnight(d);
    const merged = mergeIntervals(
      slots.map(p => {
        const s = base + minutes(p.start);
        const en = base + minutes(p.end) + (minutes(p.end) <= minutes(p.start) ? 1440 : 0);
        return [s, en];
      })
    );
    const rawMin = merged.reduce((acc, [a, b]) => acc + (b - a), 0);
    if (rawMin > 0) {
      const capped = Math.min(maxDailyMin, rawMin);
      dailyAvail.push(capped);
      dailyMap.set(d, capped);
    }
  }

  dailyAvail.sort((a, b) => b - a);
  // Repos hebdomadaire légal : max 6 jours travaillés / 7 (5 jours pour apprenti/mineur)
  const maxLegalDays = isApprentice ? 5 : 6;
  const usableDays = dailyAvail.slice(0, maxLegalDays);
  const availWeekMin = usableDays.reduce((a, b) => a + b, 0);
  const availableDaysCount = dailyAvail.length;

  const contractMin = isExtra ? 0 : Math.max(0, Number(e.contractHours || 0) * 60);
  let legalWeeklyCapMin;
  if (isApprentice) {
    legalWeeklyCapMin = Math.min(Number(e.maxWeekly ?? 35), 35) * 60;
  } else if (isPartTime && contractMin > 0 && contractMin < 35 * 60) {
    // Heures complémentaires : max +1/3 du contrat et strictement inférieur à 35 h
    legalWeeklyCapMin = Math.min(
      34.75 * 60,
      Math.round((contractMin * 4) / 3),
      Math.min(Number(e.maxWeekly ?? 48), 48) * 60
    );
  } else {
    legalWeeklyCapMin = Math.min(Number(e.maxWeekly ?? 48), 48) * 60;
  }

  const baseCapMin = isExtra
    ? 0
    : Math.min(contractMin, legalWeeklyCapMin, availWeekMin);
  const extraStandardCapMin = isExtra ? Math.min(35 * 60, legalWeeklyCapMin, availWeekMin) : 0;
  const maxLegalMin = Math.min(legalWeeklyCapMin, availWeekMin);
  const overtimePotentialMin = isExtra
    ? Math.max(0, maxLegalMin - extraStandardCapMin)
    : Math.max(0, maxLegalMin - baseCapMin);

  return {
    employee: e,
    isExtra,
    isApprentice,
    isPartTime,
    availableDaysCount,
    dailyMap,
    maxLegalDays,
    maxDailyMin,
    contractMin,
    baseCapMin,
    extraStandardCapMin,
    maxLegalMin,
    overtimePotentialMin,
  };
}

/**
 * Analyse l'adéquation entre les horaires d'ouverture / besoins de l'établissement
 * et le personnel actif saisi, dans le respect du cadre légal HCR :
 * - recommande le nombre de personnes manquantes pour éviter les heures sup et respecter la loi,
 * - calcule le volume d'heures supplémentaires à couvrir si aucun personnel supplémentaire n'est disponible,
 *   en distinguant la part absorbable légalement (<= 48h/sem, <= 10h/j, <= 6j/7, +1/3 temps partiel)
 *   de la part dépassant les plafonds légaux.
 */
export function analyzeStaffing(state, week) {
  const settings = state.settings || {};
  const closures = new Set((settings.closures || []).map(c => c.date));
  const requirements = state.requirements || [];
  const opening = settings.opening || [];
  const minOpeningStaff = Math.max(1, Number(settings.minOpeningStaff || 1));
  const maxAmpMin = Number(settings.maxAmplitudeHours ?? 13) * 60;

  const hasReqs = requirements.length > 0;
  const hasOpening = opening.length > 0;
  const source =
    hasReqs && hasOpening ? 'mixed' : hasReqs ? 'requirements' : hasOpening ? 'opening' : 'none';

  const roleDemand = new Map(); // role -> { neededMinutes, days: Set, dayNeeds: Map, dayPeaks: Map, peakSimultaneous, minDailyBrigade }
  const ensureRole = role => {
    if (!roleDemand.has(role)) {
      roleDemand.set(role, {
        role,
        neededMinutes: 0,
        days: new Set(),
        dayNeeds: new Map(),
        dayPeaks: new Map(),
        peakSimultaneous: 0,
        minDailyBrigade: 0,
      });
    }
    return roleDemand.get(role);
  };

  let openingWindowMinutes = 0;
  let genericOpeningNeededMinutes = 0;
  const genericOpeningDays = new Set();
  const genericDayNeeds = new Map();
  const genericDayPeaks = new Map();
  let genericPeakSimultaneous = 0;
  let genericMinDailyBrigade = 0;

  for (let i = 0; i < 7; i++) {
    const d = addDays(week, i);
    if (closures.has(d)) continue;
    const wd = day(d);
    const base = midnight(d);

    const dayReqs = requirements.filter(r => r.weekday === wd);
    const reqIntervalsAll = [];

    // Grouper les besoins du jour par poste pour calculer volume, pic simultané et relais d'amplitude
    const rolesToday = new Set(dayReqs.map(r => r.role));
    for (const role of rolesToday) {
      const rEntry = ensureRole(role);
      rEntry.days.add(d);
      const rList = dayReqs.filter(r => r.role === role);
      const intervals = rList.map(r => {
        const s = base + minutes(r.start);
        const en = base + minutes(r.end) + (minutes(r.end) <= minutes(r.start) ? 1440 : 0);
        reqIntervalsAll.push([s, en]);
        const minReq = (en - s) * Number(r.count || 1);
        rEntry.neededMinutes += minReq;
        rEntry.dayNeeds.set(d, (rEntry.dayNeeds.get(d) || 0) + minReq);
        return { s, en, count: Number(r.count || 1) };
      });
      const pts = [...new Set(intervals.flatMap(x => [x.s, x.en]))].sort((a, b) => a - b);
      let dayPeak = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const mid = (pts[k] + pts[k + 1]) / 2;
        const sim = intervals
          .filter(x => x.s <= mid && x.en >= mid)
          .reduce((acc, x) => acc + x.count, 0);
        if (sim > dayPeak) dayPeak = sim;
      }
      rEntry.dayPeaks.set(d, dayPeak);
      rEntry.peakSimultaneous = Math.max(rEntry.peakSimultaneous, dayPeak);

      const earliest = Math.min(...intervals.map(x => x.s));
      const latest = Math.max(...intervals.map(x => x.en));
      const totalSlotMinutesSingle = mergeIntervals(intervals.map(x => [x.s, x.en])).reduce(
        (acc, [a, b]) => acc + (b - a),
        0
      );
      // Si l'amplitude du poste dépasse 13h ou > 10h continues sur la journée, 1 personne seule ne suffit pas légalement
      const relayFactor =
        latest - earliest > maxAmpMin || totalSlotMinutesSingle > 10 * 60 ? 2 : 1;
      rEntry.minDailyBrigade = Math.max(rEntry.minDailyBrigade, Math.max(dayPeak, relayFactor));
    }

    // Analyser les plages d'ouverture de l'établissement
    const dayOpen = mergeIntervals(
      opening
        .filter(o => o.weekday === wd)
        .map(o => {
          const s = base + minutes(o.start);
          const en = base + minutes(o.end) + (minutes(o.end) <= minutes(o.start) ? 1440 : 0);
          return [s, en];
        })
    );

    if (dayOpen.length) {
      const dayOpenMin = dayOpen.reduce((acc, [a, b]) => acc + (b - a), 0);
      openingWindowMinutes += dayOpenMin;

      // Identifier les portions d'ouverture qui ne sont couvertes par aucun besoin par poste
      const pts = [
        ...new Set([
          ...dayOpen.flat(),
          ...reqIntervalsAll.flat().filter(x => dayOpen.some(([os, oe]) => x > os && x < oe)),
        ]),
      ].sort((a, b) => a - b);

      let uncoveredTodayMin = 0;
      let earliestUncovered = Infinity;
      let latestUncovered = -Infinity;

      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        const inOpen = dayOpen.some(([os, oe]) => a >= os && b <= oe);
        if (!inOpen) continue;
        const coveredByReq = reqIntervalsAll.some(([rs, re]) => rs <= a && re >= b);
        if (!coveredByReq) {
          uncoveredTodayMin += b - a;
          earliestUncovered = Math.min(earliestUncovered, a);
          latestUncovered = Math.max(latestUncovered, b);
        }
      }

      if (uncoveredTodayMin > 0) {
        genericOpeningDays.add(d);
        const dayGenMin = uncoveredTodayMin * minOpeningStaff;
        genericOpeningNeededMinutes += dayGenMin;
        genericDayNeeds.set(d, dayGenMin);
        genericDayPeaks.set(d, minOpeningStaff);
        genericPeakSimultaneous = Math.max(genericPeakSimultaneous, minOpeningStaff);
        const relay =
          latestUncovered - earliestUncovered > maxAmpMin || uncoveredTodayMin > 10 * 60
            ? minOpeningStaff * 2
            : minOpeningStaff;
        genericMinDailyBrigade = Math.max(genericMinDailyBrigade, relay);
      }
    }
  }

  const activeEmployees = (state.employees || []).filter(e => e.active);
  const capacities = activeEmployees.map(e =>
    employeeWeekCapacity(e, week, state.absences || [], settings)
  );

  // Trier par spécialisation croissante (moins de postes maîtrisés en premier) pour optimiser l'affectation
  const sortedCaps = [...capacities].sort(
    (a, b) => (a.employee.roles?.length || 0) - (b.employee.roles?.length || 0)
  );

  const remBase = new Map(sortedCaps.map(c => [c.employee.id, c.baseCapMin]));
  const remExtra = new Map(sortedCaps.map(c => [c.employee.id, c.extraStandardCapMin]));
  const remOvertime = new Map(sortedCaps.map(c => [c.employee.id, c.overtimePotentialMin]));
  const usedOvertimeByEmp = new Map(sortedCaps.map(c => [c.employee.id, 0]));

  const allocateFromPool = (poolMap, eligibleCaps, neededMin, trackOvertime = false) => {
    let remaining = neededMin;
    for (const c of eligibleCaps) {
      if (remaining <= 0) break;
      const avail = poolMap.get(c.employee.id) || 0;
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      poolMap.set(c.employee.id, avail - take);
      if (trackOvertime) {
        usedOvertimeByEmp.set(c.employee.id, (usedOvertimeByEmp.get(c.employee.id) || 0) + take);
      }
      remaining -= take;
    }
    return neededMin - remaining;
  };

  const computeDailyGaps = (dayNeedsMap, dayPeaksMap, eligible) => {
    let dailyUncoverableMin = 0;
    let maxDailyHeadcountGap = 0;
    for (const [d, needMin] of dayNeedsMap.entries()) {
      const availToday = eligible.filter(c => (c.dailyMap.get(d) || 0) > 0);
      const daySupplyMin = availToday.reduce((acc, c) => acc + (c.dailyMap.get(d) || 0), 0);
      if (needMin > daySupplyMin) {
        dailyUncoverableMin += needMin - daySupplyMin;
      }
      const peakToday = dayPeaksMap.get(d) || 1;
      if (availToday.length < peakToday) {
        maxDailyHeadcountGap = Math.max(maxDailyHeadcountGap, peakToday - availToday.length);
      }
    }
    return { dailyUncoverableMin, maxDailyHeadcountGap };
  };

  const byRole = [];
  for (const [role, info] of roleDemand.entries()) {
    const eligible = sortedCaps.filter(
      c => c.availableDaysCount > 0 && (c.employee.roles || []).includes(role)
    );
    const { dailyUncoverableMin, maxDailyHeadcountGap } = computeDailyGaps(
      info.dayNeeds,
      info.dayPeaks,
      eligible
    );
    const coveredByContract = allocateFromPool(
      remBase,
      eligible,
      Math.max(0, info.neededMinutes - dailyUncoverableMin),
      false
    );
    const afterContract = info.neededMinutes - coveredByContract;
    const coveredByExtras = allocateFromPool(
      remExtra,
      eligible,
      Math.max(0, afterContract - dailyUncoverableMin),
      false
    );
    const shortfallNoOvertime = afterContract - coveredByExtras;
    const maxAbsorbableTarget = Math.max(0, shortfallNoOvertime - dailyUncoverableMin);
    const absorbedOvertime = allocateFromPool(remOvertime, eligible, maxAbsorbableTarget, true);
    const unabsorbable = shortfallNoOvertime - absorbedOvertime;

    // Nombre minimum légal de personnes requises sur ce poste (simultanéité, relais >13h/10h, repos 7j/7)
    const restHeadcountFloor =
      info.days.size >= 7 ? Math.max(2, Math.ceil((info.peakSimultaneous * 7) / 6)) : 0;
    const legalMinHeadcount = Math.max(
      info.peakSimultaneous,
      info.minDailyBrigade,
      restHeadcountFloor
    );
    const headcountGap = Math.max(
      maxDailyHeadcountGap,
      Math.max(0, legalMinHeadcount - eligible.length)
    );
    const hoursStaffGap = shortfallNoOvertime > 0 ? Math.ceil(shortfallNoOvertime / (35 * 60)) : 0;
    const missingStaffRecommended = Math.max(headcountGap, hoursStaffGap);
    const mandatoryStaffEvenWithOvertime = Math.max(
      headcountGap,
      unabsorbable > 0 ? Math.ceil(unabsorbable / (35 * 60)) : 0
    );

    byRole.push({
      role,
      openDaysCount: info.days.size,
      neededMinutes: info.neededMinutes,
      coveredByContractMinutes: coveredByContract,
      coveredByExtrasMinutes: coveredByExtras,
      overtimeNeededMinutes: shortfallNoOvertime,
      absorbableOvertimeMinutes: absorbedOvertime,
      unabsorbableMinutes: unabsorbable,
      qualifiedCount: eligible.length,
      legalMinHeadcount,
      missingStaffRecommended,
      mandatoryStaffEvenWithOvertime,
    });
  }

  // Couverture des plages d'ouverture sans besoin spécifique par poste (tout employé actif disponible)
  let genericResult = null;
  if (genericOpeningNeededMinutes > 0) {
    const eligible = sortedCaps.filter(c => c.availableDaysCount > 0);
    const { dailyUncoverableMin, maxDailyHeadcountGap } = computeDailyGaps(
      genericDayNeeds,
      genericDayPeaks,
      eligible
    );
    const coveredByContract = allocateFromPool(
      remBase,
      eligible,
      Math.max(0, genericOpeningNeededMinutes - dailyUncoverableMin),
      false
    );
    const afterContract = genericOpeningNeededMinutes - coveredByContract;
    const coveredByExtras = allocateFromPool(
      remExtra,
      eligible,
      Math.max(0, afterContract - dailyUncoverableMin),
      false
    );
    const shortfallNoOvertime = afterContract - coveredByExtras;
    const maxAbsorbableTarget = Math.max(0, shortfallNoOvertime - dailyUncoverableMin);
    const absorbedOvertime = allocateFromPool(remOvertime, eligible, maxAbsorbableTarget, true);
    const unabsorbable = shortfallNoOvertime - absorbedOvertime;

    const restFloor =
      genericOpeningDays.size >= 7
        ? Math.max(minOpeningStaff + 1, Math.ceil((genericPeakSimultaneous * 7) / 6))
        : 0;
    const legalMinHeadcount = Math.max(
      genericPeakSimultaneous,
      genericMinDailyBrigade,
      restFloor
    );
    const headcountGap = Math.max(
      maxDailyHeadcountGap,
      Math.max(0, legalMinHeadcount - eligible.length)
    );
    const hoursStaffGap = shortfallNoOvertime > 0 ? Math.ceil(shortfallNoOvertime / (35 * 60)) : 0;

    genericResult = {
      role: 'Ouverture générale (tous postes)',
      isGenericOpening: true,
      openDaysCount: genericOpeningDays.size,
      neededMinutes: genericOpeningNeededMinutes,
      coveredByContractMinutes: coveredByContract,
      coveredByExtrasMinutes: coveredByExtras,
      overtimeNeededMinutes: shortfallNoOvertime,
      absorbableOvertimeMinutes: absorbedOvertime,
      unabsorbableMinutes: unabsorbable,
      qualifiedCount: eligible.length,
      legalMinHeadcount,
      missingStaffRecommended: Math.max(headcountGap, hoursStaffGap),
      mandatoryStaffEvenWithOvertime: Math.max(
        headcountGap,
        unabsorbable > 0 ? Math.ceil(unabsorbable / (35 * 60)) : 0
      ),
    };
    byRole.push(genericResult);
  }

  const totalNeededMinutes = byRole.reduce((a, r) => a + r.neededMinutes, 0);
  const contractCapacityMinutes = capacities.reduce((a, c) => a + c.baseCapMin, 0);
  const extraCapacityMinutes = capacities.reduce((a, c) => a + c.extraStandardCapMin, 0);
  const totalOvertimePotentialMinutes = capacities.reduce(
    (a, c) => a + c.overtimePotentialMin,
    0
  );

  const overtimeNeededMinutes = byRole.reduce((a, r) => a + r.overtimeNeededMinutes, 0);
  const absorbableOvertimeMinutes = byRole.reduce((a, r) => a + r.absorbableOvertimeMinutes, 0);
  const unabsorbableMinutes = byRole.reduce((a, r) => a + r.unabsorbableMinutes, 0);

  // Attention : même si absorbableOvertimeMinutes couvre les heures, un manque d'effectif incompressible
  // (ex. ouvert 7j/7 avec 1 seul salarié, ou amplitude > 13h avec 1 seul salarié) interdit légalement de tout couvrir seul !
  const structuralHeadcountDeficit = byRole.reduce(
    (a, r) => a + Math.max(0, r.legalMinHeadcount - r.qualifiedCount),
    0
  );
  const missingStaffCount = byRole.reduce((a, r) => a + r.missingStaffRecommended, 0);
  const minimumLegalStaffMissing = Math.max(
    structuralHeadcountDeficit,
    byRole.reduce((a, r) => a + r.mandatoryStaffEvenWithOvertime, 0)
  );

  const canCoverWithOvertimeLegally =
    totalNeededMinutes > 0 && unabsorbableMinutes === 0 && minimumLegalStaffMissing === 0;

  const recommendations = [];
  if (source === 'none') {
    recommendations.push(
      'Renseignez vos horaires d’ouverture ou vos besoins par service dans l’onglet Restaurant pour obtenir le dimensionnement légal de l’équipe.'
    );
  } else if (missingStaffCount === 0 && overtimeNeededMinutes === 0) {
    recommendations.push(
      `Selon les hypothèses du modèle, les contrats actuels (${formatHoursShort(
        contractCapacityMinutes + extraCapacityMinutes
      )} disponibles) couvrent les ${formatHoursShort(
        totalNeededMinutes
      )} estimées sans heure supplémentaire ; la couverture et les règles applicables restent à vérifier.`
    );
  } else {
    for (const r of byRole) {
      if (r.missingStaffRecommended <= 0 && r.overtimeNeededMinutes <= 0) continue;
      const reasons = [];
      if (r.openDaysCount >= 7 && r.qualifiedCount < r.legalMinHeadcount) {
        reasons.push('repos hebdomadaire obligatoire sur 7 jours d’ouverture');
      }
      if (r.legalMinHeadcount > r.qualifiedCount && r.openDaysCount < 7) {
        reasons.push('amplitude journalière / simultanéité des services');
      }
      const eqFte = (r.overtimeNeededMinutes / (35 * 60)).toFixed(1).replace('.0', '');
      recommendations.push(
        `${r.role} : ${r.missingStaffRecommended} personne(s) supplémentaire(s) recommandée(s)${
          r.overtimeNeededMinutes > 0
            ? ` (manque ${formatHoursShort(r.overtimeNeededMinutes)} hors heures sup, soit ~${eqFte} ETP 35 h)`
            : ''
        }${reasons.length ? ` — requis pour : ${reasons.join(', ')}` : ''}.`
      );
    }

    if (overtimeNeededMinutes > 0) {
      if (canCoverWithOvertimeLegally) {
        recommendations.push(
          `Si aucun personnel supplémentaire n’est disponible : ${formatHoursShort(
            overtimeNeededMinutes
          )} d’heures supplémentaires / complémentaires estimées. Le volume pourrait être absorbé selon les hypothèses du calcul (réserve estimée : ${formatHoursShort(
            totalOvertimePotentialMinutes
          )}). La répartition réelle et les règles applicables restent à vérifier.`
        );
      } else {
        recommendations.push(
          `Si aucun personnel supplémentaire n’est disponible : ${formatHoursShort(
            overtimeNeededMinutes
          )} manquent au total, dont au maximum ${formatHoursShort(
            absorbableOvertimeMinutes
          )} potentiellement absorbables. Il reste ${
            unabsorbableMinutes > 0
              ? `${formatHoursShort(unabsorbableMinutes)} hors hypothèses du modèle`
              : 'une contrainte de repos hebdomadaire / d’amplitude'
          } : un renfort estimé à ${minimumLegalStaffMissing} personne(s) est à étudier.`
        );
      }
    } else if (minimumLegalStaffMissing > 0) {
      recommendations.push(
        `Bien que le volume d’heures global semble suffisant, un renfort estimé à ${minimumLegalStaffMissing} personne(s) est à étudier selon les hypothèses de repos, d’amplitude (max ${
          settings.maxAmplitudeHours ?? 13
        } h) et d’effectif simultané.`
      );
    }
  }

  const overtimeBreakdown = capacities
    .filter(c => !c.isExtra && c.availableDaysCount > 0)
    .map(c => ({
      employeeId: c.employee.id,
      name: c.employee.name,
      roles: c.employee.roles || [],
      contractType: c.employee.contractType || 'fulltime',
      contractMinutes: c.contractMin,
      baseAvailableMinutes: c.baseCapMin,
      maxLegalMinutes: c.maxLegalMin,
      maxOvertimeMinutes: c.overtimePotentialMin,
      suggestedOvertimeMinutes: usedOvertimeByEmp.get(c.employee.id) || 0,
    }));

  return {
    configured: source !== 'none',
    source,
    openingWindowMinutes,
    minOpeningStaff,
    totalNeededMinutes,
    contractCapacityMinutes,
    extraCapacityMinutes,
    totalOvertimePotentialMinutes,
    overtimeNeededMinutes,
    absorbableOvertimeMinutes,
    unabsorbableMinutes,
    missingStaffCount,
    minimumLegalStaffMissing,
    canCoverWithOvertimeLegally,
    byRole,
    overtimeBreakdown,
    recommendations,
  };
}

// Coût salarial estimé : taux horaire brut × (1 + charges patronales %).
export function hourlyCost(employee = {}, settings = {}) {
  const rate = Number(employee?.hourlyRate);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  const charges = Math.max(0, Number(settings?.employerChargesPercent) || 0);
  return rate * (1 + charges / 100);
}

export function laborCost(minutesWorked, employee, settings) {
  const m = Number(minutesWorked) || 0;
  return Math.round(((m / 60) * hourlyCost(employee, settings)) * 100) / 100;
}

export const hasLaborCost = (employees = []) => employees.some(e => Number(e?.hourlyRate) > 0);

// Chiffre d'affaires du jour : réel s'il est saisi, sinon prévu.
export function dayRevenue(revenue = {}, date) {
  const r = revenue?.[date];
  const actual = Number(r?.actual);
  const forecast = Number(r?.forecast);
  if (actual > 0) return { amount: actual, kind: 'actual' };
  if (forecast > 0) return { amount: forecast, kind: 'forecast' };
  return { amount: 0, kind: null };
}

export const shiftEffectiveMinutes = s =>
  s.actualStart && s.actualEnd
    ? duration(s.actualStart, s.actualEnd, s.actualPause)
    : duration(s.start, s.end, s.pause);

export function laborRatio(cost, revenue) {
  const r = Number(revenue);
  if (!(r > 0)) return null;
  return Math.round((Number(cost || 0) / r) * 1000) / 10;
}

// Ratio masse salariale / CA sur [from, to[ : seuls les jours avec un CA sont comptés.
export function periodLaborRatio(state, from, to) {
  const byId = new Map((state.employees || []).map(e => [e.id, e]));
  let cost = 0;
  let revenue = 0;
  let days = 0;
  for (let d = from; d < to; d = addDays(d, 1)) {
    const { amount } = dayRevenue(state.revenue, d);
    if (!amount) continue;
    days += 1;
    revenue += amount;
    for (const s of state.shifts || []) {
      if (s.date !== d) continue;
      cost += laborCost(shiftEffectiveMinutes(s), byId.get(s.employeeId), state.settings);
    }
  }
  cost = Math.round(cost * 100) / 100;
  return { cost, revenue, days, ratio: laborRatio(cost, revenue) };
}
