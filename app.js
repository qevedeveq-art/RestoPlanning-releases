import {
  day,
  addDays,
  minutes,
  duration,
  checkShift,
  coverage,
  periodMinutes,
  isDayAvailable,
  mealCount,
  isHardIssue,
  analyzeStaffing,
  isLunchShift,
  defaultShiftBreak,
  monthHoursSummary,
  monthBounds,
  hcrDefaultMaxDailyHours,
  reconcileShift,
  reconciliationCategory,
  hasShiftEnded,
  publicationChanges,
  requirementsFor,
  laborCost,
  hasLaborCost,
  dayRevenue,
  periodLaborRatio,
} from './core.js';
import {
  ABSENCE_TYPES,
  absenceTypeLabel,
  holidayName,
  payrollSettings,
  payrollBreakdown,
  cpBalance,
} from './payroll.js';
import { buildIcs } from './share.js';
import {
  renderCostRow,
  renderRatioRow,
  revenueModal,
  renderPayrollPanel,
  renderDailyOpsPanel,
  checklistsModal,
  checklistsEditModal,
  logbookModal,
  tipsModal,
  eventsModal,
  dashboardModal,
  bindModules,
} from './screens.js';
import { HR_DATES, hrReminders, distributeTips, isTemperatureItem, checklistProgress } from './annexes.js';
import {
  STATIC_MODE,
  COPYRIGHT_SIGNATURE,
  DEMO_CONTACT_MESSAGE,
  staticApi,
  packTransferPayload,
  unpackTransferPayload,
  buildInstanceExportState,
  stripFinancialData,
  mergeInstanceState,
} from './storage.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

const app = $('#app');
const dialog = $('#modal');
const modal = $('#modal-content');
const confirmDialog = $('#confirm-modal');
const confirmContent = $('#confirm-content');
const toastsBox = $('#toasts');

let state;
let savedState;
let edition = {
  demo: false,
  demoExpired: false,
  demoExpiresIso: '2027-01-01T00:00:00',
  contactMessage: DEMO_CONTACT_MESSAGE,
  copyright: COPYRIGHT_SIGNATURE,
};
let demoTimer = null;
let view = 'dashboard';
let planningMode = 'week'; // 'week' | 'day'
let selectedDayOffset = 0;
let roleFilter = 'all';
let activeEmployeeModalId = '';
let week = monday(new Date());
let monthOverride = '';
let notice = '';
let saveStatus = 'saved'; // 'saved' | 'saving' | 'error'
let draggedShiftId = null;
let draggedPresetKey = null;
let activeBrushKey = '';
// Préférences d'affichage propres à cet ordinateur. Sans choix enregistré, les petits
// écrans privilégient la grille du planning (menu réduit, palette masquée).
function readPref(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function writePref(key, value) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Préférence non conservée
  }
}
function isSmallScreen() {
  return (Number(globalThis.innerWidth) || 1600) < 1500;
}
let sidebarPref = readPref('resto.sidebarCollapsed');
function sidebarCollapsed() {
  return sidebarPref === null ? isSmallScreen() : sidebarPref === '1';
}
let slotPaletteHidden = (() => {
  const v = readPref('resto.slotPaletteHidden');
  return v === null ? isSmallScreen() : v === '1';
})();
let updateInfo = null; // résultat de la vérification hebdomadaire des mises à jour
let updateCheckStarted = false;
let updateDismissed = false;
let updateBusy = '';

const undoStack = [];
const redoStack = [];

const ROLE_THEMES = ['sage', 'terracotta', 'amber', 'slate', 'plum', 'olive', 'teal'];
const ROLE_THEME_LABELS = {
  sage: 'Sauge (Salle)',
  terracotta: 'Terracotta (Cuisine)',
  amber: 'Ambre (Bar)',
  slate: 'Ardoise (Plonge)',
  plum: 'Prune (Accueil)',
  olive: 'Olive (Pâtisserie)',
  teal: 'Océan (Direction)',
};
const CONTRACT_TYPES = {
  fulltime: 'CDI/CDD Temps plein',
  parttime: 'Temps partiel',
  apprentice: 'Apprenti / Mineur',
  extra: 'Extra / Vacation',
};

const ICONS = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  planning:
    '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 10v11M15 10v11"/>',
  employees:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  legal:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  logout:
    '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  sparkle:
    '<path d="m12 3 1.9 5.8L20 10.8l-6.1 1.9L12 18.5l-1.9-5.8L4 10.8l6.1-2z"/>',
  alert:
    '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};

const icon = (name, cls = '') =>
  `<svg class="svg-icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const esc = x =>
  String(x ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

function dateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function monday(d) {
  const n = new Date(d);
  n.setDate(n.getDate() - ((n.getDay() + 6) % 7));
  return dateStr(n);
}

const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const short = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const fmt = d =>
  new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const hours = m => `${Math.floor(m / 60)} h ${String(Math.round(m) % 60).padStart(2, '0')}`;
const euros = n =>
  Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const clock = m =>
  `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(
    ((m % 60) + 60) % 60
  ).padStart(2, '0')}`;
const id = () => crypto.randomUUID();
const eById = i => state.employees.find(e => e.id === i);
const weekShifts = () => state.shifts.filter(s => s.date >= week && s.date < addDays(week, 7));
const name = e => esc(e?.name || 'Employé inconnu');
const opt = (value, label, isSelected = false) =>
  `<option value="${esc(value)}" ${isSelected ? 'selected' : ''}>${esc(label)}</option>`;

function activeMonthStr() {
  const mStart = week.slice(0, 7);
  const mEnd = addDays(week, 6).slice(0, 7);
  if (monthOverride && (monthOverride === mStart || monthOverride === mEnd)) {
    return monthOverride;
  }
  // Par défaut, mois contenant le jeudi de la semaine affichée (norme calendrier)
  return addDays(week, 3).slice(0, 7);
}

function monthShortLabel(monthStr) {
  return new Date(monthStr + '-15T12:00:00')
    .toLocaleDateString('fr-FR', { month: 'short' })
    .toUpperCase();
}

function globalWorkSlots() {
  if (Array.isArray(state?.settings?.workSlots) && state.settings.workSlots.length) {
    return state.settings.workSlots;
  }
  return [
    {
      id: 'slot-midi',
      label: 'Service Midi',
      start: '11:30',
      end: '15:00',
      pause: Number(state?.settings?.lunchBreakMinutes ?? 30),
    },
    {
      id: 'slot-soir',
      label: 'Service Soir',
      start: '18:30',
      end: '23:00',
      pause: Number(state?.settings?.dinnerBreakMinutes ?? 0),
    },
  ];
}

function effectiveWorkSlotsFor(emp) {
  if (emp && Array.isArray(emp.workSlots) && emp.workSlots.length) {
    return emp.workSlots;
  }
  return globalWorkSlots();
}

function roleTheme(role) {
  const explicit = state?.settings?.roleColors?.[role];
  if (explicit && ROLE_THEMES.includes(explicit)) return `role-${explicit}`;
  const idx = Math.max(0, (state?.roles || []).indexOf(role));
  return `role-${ROLE_THEMES[idx % ROLE_THEMES.length]}`;
}

function toast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span>${esc(message)}</span><button type="button" aria-label="Fermer">×</button>`;
  el.querySelector('button').onclick = () => el.remove();
  toastsBox.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function askConfirm(title, message, confirmLabel = 'Confirmer', isDanger = false) {
  return new Promise(resolve => {
    let settled = false;
    confirmContent.innerHTML = `
      <div class="modal-head">
        <div><span class="eyebrow">CONFIRMATION</span><h2>${esc(title)}</h2></div>
        <button type="button" class="icon" data-confirm-cancel aria-label="Fermer">×</button>
      </div>
      <p class="st-11305a">${esc(message)}</p>
      <div class="form-actions">
        <button type="button" class="secondary" data-confirm-cancel>Annuler</button>
        <button type="button" class="${isDanger ? 'danger' : 'primary'}" data-confirm-ok>${esc(
          confirmLabel
        )}</button>
      </div>`;
    const finish = val => {
      if (settled) return;
      settled = true;
      if (confirmDialog.open) confirmDialog.close();
      resolve(val);
    };
    confirmDialog.addEventListener('close', () => finish(false), { once: true });
    $('[data-confirm-ok]', confirmContent).onclick = () => finish(true);
    $$('[data-confirm-cancel]', confirmContent).forEach(b => (b.onclick = () => finish(false)));
    confirmDialog.showModal();
  });
}

async function api(path, method = 'GET', data) {
  if (STATIC_MODE) return staticApi(path, method, data);
  const r = await fetch('/api/' + path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || 'Erreur');
  return result;
}

function snapshotForUndo() {
  if (!savedState) return;
  undoStack.push(structuredClone(savedState));
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
}

async function save({ recordUndo = true } = {}) {
  try {
    saveStatus = 'saving';
    if (recordUndo) snapshotForUndo();
    if (savedState) {
      const old = new Map(savedState.shifts.map(s => [s.id, s]));
      const current = new Map(state.shifts.map(s => [s.id, s]));
      const changes = [];
      for (const [sid, shift] of current) {
        const before = old.get(sid);
        if (!before) changes.push({ type: 'Ajout', date: shift.date, employeeId: shift.employeeId });
        else if (JSON.stringify(before) !== JSON.stringify(shift))
          changes.push({ type: 'Modification', date: shift.date, employeeId: shift.employeeId });
      }
      for (const [sid, shift] of old) {
        if (!current.has(sid))
          changes.push({ type: 'Suppression', date: shift.date, employeeId: shift.employeeId });
      }
      const closed = new Set(state.closedMonths || []);
      const blocked = changes.filter(c => closed.has(String(c.date).slice(0, 7)));
      if (blocked.length) {
        if (recordUndo) undoStack.pop();
        state = structuredClone(savedState);
        saveStatus = 'saved';
        render();
        toast(
          `Mois clôturé (${[...new Set(blocked.map(c => String(c.date).slice(0, 7)))].join(', ')}) : rouvrez-le depuis le Bilan mensuel pour le modifier.`,
          'warn'
        );
        return false;
      }
      if (changes.length) {
        state.history = [
          ...(state.history || []),
          ...changes.map(c => ({ ...c, at: new Date().toISOString() })),
        ].slice(-2000);
      }
    }
    await api('state', 'POST', state);
    savedState = structuredClone(state);
    saveStatus = 'saved';
    render();
    return true;
  } catch (e) {
    saveStatus = 'error';
    render();
    toast(e.message, 'error');
    return false;
  }
}

async function undo() {
  if (!undoStack.length) return;
  redoStack.push(structuredClone(state));
  state = undoStack.pop();
  await save({ recordUndo: false });
  toast('Action annulée.');
}

async function redo() {
  if (!redoStack.length) return;
  undoStack.push(structuredClone(state));
  state = redoStack.pop();
  await save({ recordUndo: false });
  toast('Action rétablie.');
}

function open(title, content) {
  activeEmployeeModalId = '';
  modal.innerHTML = `<div class="modal-head"><div><span class="eyebrow">RESTOPLANNING</span><h2>${title}</h2></div><button type="button" class="icon" data-close aria-label="Fermer">×</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}

const input = (label, key, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const select = (label, key, options) =>
  `<label>${label}<select name="${key}">${options}</select></label>`;

function weekbar() {
  return `<div class="weekbar"><button type="button" class="icon" data-action="prev" aria-label="Semaine précédente">‹</button><strong>${fmt(
    week
  )} – ${fmt(addDays(week, 6))} ${week.slice(
    0,
    4
  )}</strong><button type="button" class="icon" data-action="next" aria-label="Semaine suivante">›</button><button type="button" class="text-button" data-action="today">Aujourd’hui</button></div>`;
}

function gaps() {
  return Array.from({ length: 7 }, (_, i) =>
    coverage(requirementsFor(state), state.shifts, addDays(week, i), state.settings)
  ).flat();
}

function renderCoverageByDay(closuresSet) {
  const head = total => `<div class="coverage-head"><h3>Couverture des besoins</h3>${total ? `<span class="pill warning">${total} manque${total > 1 ? 's' : ''}</span>` : ''}</div>`;
  if (!state.requirements.length) {
    return `<section class="panel coverage-panel">${head(0)}<p class="footnote">Aucun besoin par poste configuré. <button type="button" class="text-button" data-action="requirement">Ajouter un besoin</button></p></section>`;
  }
  let total = 0;
  const cols = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(week, i);
    const label = `<strong>${short[day(d)]} ${fmt(d)}</strong>`;
    if (closuresSet.has(d)) return `<div class="coverage-day is-ok">${label}<span class="pill muted">Fermé</span></div>`;
    const missing = coverage(requirementsFor(state), state.shifts, d, state.settings).filter(
      g => roleFilter === 'all' || g.role === roleFilter
    );
    total += missing.reduce((a, g) => a + g.missing, 0);
    if (!missing.length) return `<div class="coverage-day is-ok">${label}<span class="pill success">✓</span></div>`;
    return `<div class="coverage-day">${label}<div class="coverage-pills">${missing
      .map(g => {
        const key = `${addDays(d, Math.floor(g.start / 1440))}|${esc(g.role)}|${clock(g.start)}|${clock(g.end)}`;
        return `<button type="button" class="gap-btn" data-fill-gap="${key}" title="Cliquer pour affecter ce créneau">＋${g.missing} ${esc(g.role)} ${clock(g.start)}–${clock(g.end)}</button><button type="button" class="text-button" data-create-gap="${key}">À pourvoir</button>`;
      })
      .join('')}</div></div>`;
  }).join('');
  const pauseNote = weekShifts().some(s => Number(s.pause || 0) > 0 && !s.pauseStart)
    ? '<p class="footnote">Couverture à confirmer : certaines pauses n’ont pas d’horaire précis et ne sont pas déduites.</p>'
    : '';
  return `<section class="panel coverage-panel">${head(total)}<div class="coverage-days">${cols}</div>${pauseNote}</section>`;
}

function openShiftsForWeek() {
  return (state.openShifts || []).filter(s => s.date >= week && s.date < addDays(week, 7));
}

function renderOpenShifts() {
  const slots = openShiftsForWeek().filter(s => roleFilter === 'all' || s.role === roleFilter);
  if (!slots.length) return '';
  return `<section class="panel"><div class="panel-title"><div><div class="eyebrow">À POURVOIR</div><h2>Créneaux sans salarié (${slots.length})</h2></div></div>
    <p class="footnote">Ces créneaux ne sont pas comptés comme couverts tant qu’ils ne sont pas affectés.</p>
    ${slots.map(s => `<div class="setting-line"><span><strong>${esc(days[day(s.date)])} ${esc(fmt(s.date))} · ${esc(s.role)}</strong><small>${esc(s.start)}–${esc(s.end)} · pause ${Number(s.pause || 0)} min</small></span><div class="setting-actions"><button type="button" class="secondary small" data-assign-open="${esc(s.id)}">Affecter</button><button type="button" class="icon" data-delete-open="${esc(s.id)}" aria-label="Supprimer le créneau">×</button></div></div>`).join('')}</section>`;
}

function openShiftForm(prefill = {}, afterSave = null) {
  if (!state.roles.length) return toast('Configurez d’abord un poste.', 'warn');
  open('Créer un créneau à pourvoir', `<form id="open-shift-form"><div class="form-grid">
    ${input('Date', 'date', prefill.date || week, 'date', 'required')}
    ${select('Poste', 'role', state.roles.map(r => opt(r, r, r === prefill.role)).join(''))}
    ${input('Début', 'start', prefill.start || '11:30', 'time', 'required')}
    ${input('Fin', 'end', prefill.end || '15:00', 'time', 'required')}
    ${input('Pause prévue (minutes)', 'pause', 0, 'number', 'min="0" max="1439" required')}
    </div><p class="footnote">Une pause sans heure précise devra être organisée et vérifiée.</p><div class="form-actions"><button type="button" class="secondary" data-close>Annuler</button><button class="primary">Ajouter</button></div></form>`);
  $('#open-shift-form', modal).onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const slot = { id: id(), date: f.get('date'), role: f.get('role'), start: f.get('start'), end: f.get('end'), pause: Number(f.get('pause')) };
    if (!state.roles.includes(slot.role) || !slot.date || !slot.start || !slot.end || slot.start === slot.end || !Number.isFinite(slot.pause) || slot.pause < 0 || slot.pause >= duration(slot.start, slot.end, 0)) return toast('Vérifiez le poste, les horaires et la pause.', 'error');
    (state.openShifts ??= []).push(slot);
    dialog.close();
    if (await save()) {
      toast('Créneau à pourvoir ajouté.');
      if (afterSave) afterSave();
    }
  };
}

function assignOpenShift(slotId, afterSave = null) {
  const slot = (state.openShifts || []).find(s => s.id === slotId);
  if (!slot) return toast('Créneau introuvable.', 'warn');
  const candidates = state.employees.filter(e => e.active).map(e => {
    const shift = { ...slot, employeeId: e.id, pauseStart: '' };
    return { e, issues: checkShift(shift, e, state.shifts, state.absences, state.settings) };
  });
  open('Affecter le créneau', `<p>${esc(fmt(slot.date))} · ${esc(slot.role)} · ${esc(slot.start)}–${esc(slot.end)}</p><p class="footnote">Les contrôles sont indicatifs ; les pauses libres et les accords applicables restent à vérifier.</p>${candidates.length ? candidates.map(({ e, issues: list }) => `<div class="setting-line"><span><strong>${name(e)}</strong><small>${list.length ? esc(list.join(' · ')) : 'Aucune alerte détectée'}</small></span><button type="button" class="secondary small" data-assign-person="${esc(e.id)}" ${list.some(isHardIssue) ? 'disabled' : ''}>Choisir</button></div>`).join('') : '<p>Aucun salarié actif.</p>'}`);
  $$('[data-assign-person]', modal).forEach(button => button.onclick = async () => {
    const employee = state.employees.find(e => e.id === button.dataset.assignPerson && e.active);
    const current = (state.openShifts || []).find(s => s.id === slotId);
    if (!employee || !current) return toast('Créneau ou salarié indisponible.', 'error');
    const shift = { ...current, employeeId: employee.id, pauseStart: '' };
    const found = checkShift(shift, employee, state.shifts, state.absences, state.settings);
    if (found.some(isHardIssue)) return toast('Un conflit empêche cette affectation.', 'error');
    if (found.length && !(await askConfirm('Alertes à vérifier', found.join('\n'), 'Affecter'))) return;
    state.shifts.push(shift);
    state.openShifts = state.openShifts.filter(s => s.id !== slotId);
    dialog.close();
    if (await save()) {
      toast('Créneau affecté.');
      if (afterSave) afterSave();
    }
  });
}

function overlappingWeekShifts() {
  const from = addDays(week, -1);
  const to = addDays(week, 7);
  return state.shifts.filter(
    s => s.date >= from && s.date < to && periodMinutes(s, week, to) > 0
  );
}

function issues() {
  const shiftIssues = weekShifts().flatMap(s =>
    checkShift(s, eById(s.employeeId), state.shifts, state.absences, state.settings).map(
      message => ({ s, message })
    )
  );
  const wEnd = addDays(week, 7);
  const contractIssues = state.employees
    .filter(e => e.active && e.contractType !== 'extra' && Number(e.contractHours) > 0)
    .flatMap(e => {
      const total = state.shifts
        .filter(s => s.employeeId === e.id)
        .reduce((v, s) => v + periodMinutes(s, week, wEnd), 0);
      return total > Number(e.contractHours) * 60
        ? [
            {
              s: { employeeId: e.id, date: week },
              message: `Heures contractuelles dépassées : ${hours(Math.round(total))} sur ${
                e.contractHours
              } h`,
            },
          ]
        : [];
    });
  return [...shiftIssues, ...contractIssues];
}

const LEGAL_TIME_MESSAGES = new Set([
  'Limite journalière dépassée',
  'Limite hebdomadaire dépassée',
  'Amplitude journalière dépassée',
  'Repos entre services insuffisant',
  'Repos hebdomadaire manquant (7 jours consécutifs)',
  'Repos hebdomadaire continu à vérifier',
  'Pause légale insuffisante (20 min min.)',
  'Pause jeune travailleur à vérifier (30 min)',
  'Horaire de pause à vérifier',
  'Plus d’une coupure sur la journée',
  'Séquence de coupure inférieure à 2 h',
  'Travail de nuit réglementé (apprenti/mineur)',
  'Chevauchement de services',
]);

// Seules les vraies infractions légales HCR remontent dans le bandeau d'alerte :
// les heures supplémentaires légales (ex. 43 h sur contrat 39 h, <= 48 h) s'affichent dans TOTAL SEM.
function legalTimeIssues() {
  return issues().filter(x => LEGAL_TIME_MESSAGES.has(x.message));
}

function renderLegalWarningsBanner() {
  const list = legalTimeIssues();
  if (!list.length) return '';
  // Regrouper par employé et par jour de service pour indiquer précisément le créneau concerné
  const byEmp = new Map();
  for (const item of list) {
    const empName = eById(item.s.employeeId)?.name || 'Employé';
    if (!byEmp.has(empName)) byEmp.set(empName, new Map());
    const byDate = byEmp.get(empName);
    const dKey = item.s.date || '';
    if (!byDate.has(dKey)) byDate.set(dKey, new Set());
    byDate.get(dKey).add(item.message);
  }
  const summary = [...byEmp.entries()]
    .slice(0, 4)
    .map(([empName, byDate]) => {
      const details = [...byDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dt, msgs]) => {
          const dayPrefix = dt ? `${short[day(dt)]} ${fmt(dt)} : ` : '';
          return `${dayPrefix}${[...msgs].join(', ')}`;
        })
        .join(' ; ');
      return `${esc(empName)} (${esc(details)})`;
    })
    .join(' · ');
  const more = byEmp.size > 4 ? ` et ${byEmp.size - 4} autre(s)` : '';
  const hasCritical = list.some(x =>
    [
      'Limite journalière dépassée',
      'Limite hebdomadaire dépassée',
      'Amplitude journalière dépassée',
      'Repos hebdomadaire manquant (7 jours consécutifs)',
      'Chevauchement de services',
    ].includes(x.message)
  );
  return `<div class="advisor-banner ${hasCritical ? 'is-critical' : ''}" role="status">
    <span><strong>⚠ Horaires à vérifier :</strong> ${summary}${more}</span>
  </div>`;
}

const LEGAL_CRITICAL_MESSAGES = new Set([
  'Limite journalière dépassée',
  'Limite hebdomadaire dépassée',
  'Amplitude journalière dépassée',
  'Repos hebdomadaire manquant (7 jours consécutifs)',
  'Chevauchement de services',
]);

function legalIssueExplanation(message) {
  if (message === 'Chevauchement de services') return 'Deux services se chevauchent : ouvrez le service pour corriger les horaires.';
  if (message === 'Horaire de pause à vérifier') return 'La pause est prévue sans heure précise ; sa couverture reste à organiser.';
  if (message.includes('Pause')) return 'Vérifiez la durée et le placement de la pause réellement prise.';
  if (message.includes('Repos')) return 'Vérifiez les horaires de reprise et les dispositions applicables.';
  return 'Ouvrez le service et vérifiez la limite applicable au contrat et au poste.';
}

// Vue d'ensemble : panneau structuré (une carte par salarié, une ligne par service)
function renderLegalWarningsPanel({ compact = false } = {}) {
  const list = legalTimeIssues();
  if (!list.length) return '';
  const byEmp = new Map();
  for (const item of list) {
    const empId = item.s.employeeId || '';
    if (!byEmp.has(empId)) byEmp.set(empId, new Map());
    const byShift = byEmp.get(empId);
    const key = item.s.id || `${item.s.date}|${item.s.start}`;
    if (!byShift.has(key)) byShift.set(key, { s: item.s, msgs: new Set() });
    byShift.get(key).msgs.add(item.message);
  }
  const criticalCount = list.filter(x => LEGAL_CRITICAL_MESSAGES.has(x.message)).length;
  const isCrit = entry => [...entry.msgs].some(m => LEGAL_CRITICAL_MESSAGES.has(m));
  const cards = [...byEmp.entries()]
    .map(([empId, byShift]) => {
      const entries = [...byShift.values()].sort((a, b) =>
        `${a.s.date}${a.s.start}`.localeCompare(`${b.s.date}${b.s.start}`)
      );
      return { empId, entries, crit: entries.filter(isCrit).length };
    })
    .sort((a, b) => b.crit - a.crit || b.entries.length - a.entries.length);
  const card = ({ empId, entries, crit }) => {
    const emp = eById(empId);
    const rows = entries
      .map(entry => {
        const { s } = entry;
        const dayLabel = s.date ? `${short[day(s.date)]} ${fmt(s.date)}` : '';
        const time = s.start && s.end ? `${esc(s.start)}–${esc(s.end)}` : '';
        const tags = [...entry.msgs]
          .map(
            m => {
              const category = m === 'Chevauchement de services' ? 'Conflit' :
                m.includes('à vérifier') ? 'À confirmer' : 'Limite à examiner';
              return `<span class="legal-tag ${LEGAL_CRITICAL_MESSAGES.has(m) ? 'is-critical' : ''}" title="${esc(legalIssueExplanation(m))}"><strong>${category} :</strong> ${esc(m)} <small>${esc(legalIssueExplanation(m))}</small></span>`;
            }
          )
          .join('');
        const attrs = s.id
          ? `type="button" data-edit-shift="${esc(s.id)}" title="Ouvrir ce service"`
          : 'type="button" disabled';
        return `<li><button class="legal-row ${isCrit(entry) ? 'is-critical' : ''}" ${attrs}>
            <span class="legal-when"><strong>${esc(dayLabel)}</strong><small>${time}${s.role ? ` · ${esc(s.role)}` : ''}</small></span>
            <span class="legal-tags">${tags}</span>
          </button></li>`;
      })
      .join('');
    return `<article class="legal-card ${crit ? 'is-critical' : ''}">
        <header>
          ${emp ? `<button type="button" class="legal-emp" data-employee-view="${esc(emp.id)}">${name(emp)}</button>` : `<strong class="legal-emp">${name(emp)}</strong>`}
          <span class="pill ${crit ? 'danger-pill' : 'warning'}">${entries.length} service${entries.length > 1 ? 's' : ''}</span>
        </header>
        <ul>${rows}</ul>
      </article>`;
  };
  const maxVisible = compact ? 3 : 6;
  const visible = cards.slice(0, maxVisible);
  const hidden = cards.slice(maxVisible);
  return `<section class="legal-panel ${compact ? 'is-compact' : ''} ${criticalCount ? 'is-critical' : ''}" role="status" aria-label="Horaires à vérifier">
    <div class="legal-head">
      <div class="legal-title">
        <span class="legal-icon" aria-hidden="true">⚠</span>
        <div>
          <h2>Horaires à vérifier</h2>
          <small>${list.length} point${list.length > 1 ? 's' : ''} · ${byEmp.size} salarié${byEmp.size > 1 ? 's' : ''} concerné${byEmp.size > 1 ? 's' : ''} cette semaine</small>
        </div>
      </div>
      <div class="legal-head-actions">
        ${criticalCount ? `<span class="pill danger-pill">${criticalCount} prioritaire${criticalCount > 1 ? 's' : ''}</span>` : ''}
        ${compact ? '' : '<button type="button" class="text-button" data-view="planning">Voir le planning →</button>'}
      </div>
    </div>
    <div class="legal-grid">${visible.map(card).join('')}</div>
    ${hidden.length ? `<details class="legal-more"><summary>Afficher ${hidden.length} autre${hidden.length > 1 ? 's' : ''} salarié${hidden.length > 1 ? 's' : ''}</summary><div class="legal-grid">${hidden.map(card).join('')}</div></details>` : ''}
    <p class="legal-foot">Cliquez sur un service pour le corriger. Contrôle indicatif, sans valeur de preuve de conformité.</p>
  </section>`;
}

function backupStatusInfo() {
  const ts = state.settings?.lastBackupAt;
  if (!ts) return { overdue: true, text: 'Aucune sauvegarde externe enregistrée' };
  const diffDays = Math.floor((Date.now() - Date.parse(ts)) / 86400000);
  const dateLabel = new Date(ts).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return {
    overdue: diffDays >= 7,
    text: `Dernière sauvegarde le ${dateLabel}${diffDays >= 7 ? ` (${diffDays} j)` : ''}`,
  };
}

function layout(content) {
  const statusMap = {
    saved: ['', 'Données enregistrées'],
    saving: ['saving', 'Enregistrement…'],
    error: ['error', 'Erreur de sauvegarde'],
  }[saveStatus];
  const initialLetter = esc((state.settings.name || 'R').trim().slice(0, 1).toUpperCase());

  return `
    <aside class="sidebar ${sidebarCollapsed() ? 'is-collapsed' : ''}">
      <div class="brand">
        <span class="brand-icon">R</span>
        <div><strong>resto<span>planning</span></strong><small>LE SERVICE, ENSEMBLE</small></div>
        <button type="button" class="sidebar-toggle" data-action="toggle-sidebar" aria-expanded="${!sidebarCollapsed()}" aria-label="${
          sidebarCollapsed() ? 'Déplier le menu' : 'Réduire le menu'
        }" title="${sidebarCollapsed() ? 'Déplier le menu' : 'Réduire le menu pour agrandir le planning'}">${sidebarCollapsed() ? '»' : '«'}</button>
      </div>
      <div class="side-label">ESPACE RESPONSABLE</div>
      <nav>
        ${[
          ['dashboard', 'dashboard', 'Vue d’ensemble'],
          ['planning', 'planning', 'Planning'],
          ['employees', 'employees', 'Équipe'],
          ['settings', 'settings', 'Restaurant'],
          ['legal', 'legal', 'Informations légales'],
        ]
          .map(
            ([v, ic, t]) =>
              `<button type="button" class="nav ${
                view === v ? 'active' : ''
              }" data-view="${v}" title="${t}">${icon(ic)}<span class="nav-label">${t}</span></button>`
          )
          .join('')}
      </nav>
      <div class="sidebar-bottom">
        <div class="side-dot"></div>
        <div class="sidebar-meta">
          <strong>${esc(state.settings.name)}</strong>
          <small>access-ia.pro</small>
        </div>
        <button type="button" class="logout" data-action="logout" title="Verrouiller / Déconnexion" aria-label="Déconnexion">${icon(
          'logout'
        )}</button>
      </div>
    </aside>
    <main>
      <header class="topbar">
        <div>
          <span class="crumb">ESPACE DE TRAVAIL</span>
          <span class="crumb-sep">/</span>
          <strong>${
            {
              dashboard: 'Vue d’ensemble',
              planning: 'Planning',
              employees: 'Équipe',
              settings: 'Restaurant',
              legal: 'Informations légales',
            }[view]
          }</strong>
        </div>
        <div class="top-right">
          ${
            edition.demo
              ? '<span class="pill warning">VERSION DÉMO · Valable jusqu’au 1er janv. 2027</span>'
              : ''
          }
          <div class="history-controls">
            <button type="button" class="icon" data-action="undo" title="Annuler (Cmd/Ctrl+Z)" aria-label="Annuler" ${
              !undoStack.length ? 'disabled' : ''
            }>${icon('undo', 'sm')}</button>
            <button type="button" class="icon" data-action="redo" title="Rétablir (Cmd/Ctrl+Maj+Z)" aria-label="Rétablir" ${
              !redoStack.length ? 'disabled' : ''
            }>${icon('redo', 'sm')}</button>
          </div>
          <span class="status-dot ${statusMap[0]}"></span>
          <span class="status-label">${statusMap[1]}</span>
          <span class="avatar">${initialLetter}</span>
        </div>
      </header>
      <div class="content">
        ${renderUpdateBanner()}
        ${
          notice
            ? `<div class="notice"><span>${esc(
                notice
              )}</span><button type="button" data-action="dismiss" aria-label="Fermer">×</button></div>`
            : ''
        }
        ${content}
      </div>
      <footer class="app-footer">${esc(COPYRIGHT_SIGNATURE)}</footer>
    </main>`;
}

function renderStaffingAdvisorSection(diag) {
  if (!diag.configured) {
    return `
      <section class="panel advisor-panel">
        <div class="panel-title st-d51702">
          <div>
            <div class="eyebrow">ESTIMATION D’EFFECTIF ET D’HEURES</div>
            <h2>Recommandations d’effectif</h2>
          </div>
          <button type="button" class="secondary small" data-view="settings">Configurer l’ouverture →</button>
        </div>
        <p class="footnote st-53896a">Ajoutez les horaires d’ouverture de l’établissement ou vos besoins par service dans <strong>Restaurant</strong> pour calculer automatiquement le personnel manquant et les heures supplémentaires à prévoir.</p>
      </section>`;
  }

  const isCritical = diag.minimumLegalStaffMissing > 0 || diag.unabsorbableMinutes > 0;
  const isWarn = !isCritical && (diag.missingStaffCount > 0 || diag.overtimeNeededMinutes > 0);
  const panelCls = isCritical ? 'advisor-danger' : isWarn ? 'advisor-warn' : '';
  const pillCls = isCritical ? 'danger-pill' : isWarn ? 'warning' : 'success';
  const pillText = isCritical
    ? `Renfort à étudier (estimé +${diag.minimumLegalStaffMissing} pers.)`
    : isWarn
    ? `Possibilité estimée : ${hours(diag.overtimeNeededMinutes)} d’heures sup. (ou +${diag.missingStaffCount} pers.)`
    : 'Aucun manque estimé en volume';

  return `
    <section class="panel advisor-panel ${panelCls}">
      <div class="panel-title">
        <div>
          <div class="eyebrow">ESTIMATION D’EFFECTIF</div>
          <h2>Adéquation ouverture / personnel saisi</h2>
        </div>
        <div class="actions">
          <span class="pill ${pillCls}">${esc(pillText)}</span>
          <button type="button" class="secondary small" data-action="staffing-advisor">Détail complet →</button>
        </div>
      </div>

      <div class="advisor-cards">
        <div class="advisor-card">
          <span>BESOIN HEBDO VS CONTRATS</span>
          <strong>${hours(diag.totalNeededMinutes)}</strong>
          <small>Capacité hors h. sup : ${hours(
            diag.contractCapacityMinutes + diag.extraCapacityMinutes
          )}${
    diag.openingWindowMinutes
      ? ` · Amplitude ouverture : ${hours(diag.openingWindowMinutes)}`
      : ''
  }</small>
        </div>

        <div class="advisor-card ${
          isCritical ? 'highlight-danger' : diag.missingStaffCount > 0 ? 'highlight-warn' : ''
        }">
          <span>RENFORT ESTIMÉ SANS H. SUP.</span>
          <strong>${
            diag.missingStaffCount > 0
              ? `+${diag.missingStaffCount} personne${diag.missingStaffCount > 1 ? 's' : ''}`
              : '0 personne'
          }</strong>
          <small>${
            diag.minimumLegalStaffMissing > 0
              ? `Dont ${diag.minimumLegalStaffMissing} à étudier même avec heures sup.`
              : diag.missingStaffCount > 0
              ? 'Recommandé pour éviter le recours aux heures sup.'
              : 'Couverture par créneau à vérifier'
          }</small>
        </div>

        <div class="advisor-card ${
          diag.unabsorbableMinutes > 0
            ? 'highlight-danger'
            : diag.overtimeNeededMinutes > 0
            ? 'highlight-warn'
            : ''
        }">
          <span>SI AUCUN PERSONNEL SUPPLÉMENTAIRE (HEURES SUP.)</span>
          <strong>${hours(diag.overtimeNeededMinutes)}</strong>
          <small>${
            diag.overtimeNeededMinutes === 0
              ? `Aucune heure sup. estimée (réserve théorique : ${hours(
                  diag.totalOvertimePotentialMinutes
                )})`
              : diag.canCoverWithOvertimeLegally
              ? `Volume potentiellement absorbable (réserve estimée : ${hours(
                  diag.totalOvertimePotentialMinutes
                )})`
              : `Max ${hours(diag.absorbableOvertimeMinutes)} potentiellement absorbables · ${hours(
                  diag.unabsorbableMinutes
                )} hors hypothèses du modèle`
          }</small>
        </div>
      </div>

      <p class="footnote">Estimation indicative : les volumes ne prouvent ni la couverture de chaque créneau ni la conformité des contrats, repos et pauses.</p>
      <ul class="advisor-list">
        ${diag.recommendations.map(r => `<li>${esc(r)}</li>`).join('')}
      </ul>
    </section>`;
}

function dashboard() {
  const shifts = weekShifts();
  const g = gaps();
  const diag = analyzeStaffing(state, week);
  const total = shifts.reduce((a, s) => a + duration(s.start, s.end, s.pause), 0);
  const currentMonth = activeMonthStr();
  const monthTotal = state.employees.reduce(
    (acc, e) => acc + monthHoursSummary(state.shifts, e.id, currentMonth).effectiveMinutes,
    0
  );
  const bkp = backupStatusInfo();
  const todayStr = dateStr(new Date());
  const todayShifts = state.shifts
    .filter(s => s.date === todayStr)
    .sort((a, b) => a.start.localeCompare(b.start));

  return `
    <div class="page-head">
      <div>
        <div class="eyebrow">VOTRE RESTAURANT, EN UN COUP D’ŒIL</div>
        <h1>${esc(state.settings.name)}<span class="accent">.</span></h1>
        <p>Pilotez vos services simplement et gardez une vue directe sur les heures de l’équipe.</p>
      </div>
      <div class="actions">
        <button type="button" class="secondary" data-action="transfer">⇄ Autre instance</button>
        <button type="button" class="secondary" data-view="planning">${icon(
          'planning',
          'sm'
        )} Ouvrir le planning</button>
        <button type="button" class="primary" data-action="shift">${icon(
          'plus',
          'sm'
        )} Ajouter un service</button>
      </div>
    </div>
    ${(!state.employees.length || !state.requirements.length) ? `<details class="panel setup-guide"><summary>Bien démarrer : 4 étapes</summary>
      <p class="footnote">Configurez uniquement ce dont votre établissement a besoin ; vous pouvez revenir sur chaque étape plus tard.</p>
      <ol><li>Restaurant et horaires <button type="button" class="text-button" data-action="general">Restaurant</button> <button type="button" class="text-button" data-action="opening">Horaires</button></li>
      <li>Postes <button type="button" class="text-button" data-action="roles">Configurer</button></li>
      <li>Équipe et disponibilités <button type="button" class="text-button" data-action="employee">Ajouter un salarié</button></li>
      <li>Besoins par service <button type="button" class="text-button" data-action="requirement">Ajouter un besoin</button></li></ol>
      <button type="button" class="secondary small" data-action="onboarding-example">Voir un exemple fictif</button></details>` : ''}
    <div class="section-top">
      <div><div class="eyebrow">CETTE SEMAINE</div><h2>Indicateurs clés</h2></div>
      ${weekbar()}
    </div>
    <div class="metrics">
      <article>
        <span>HEURES SEMAINE</span>
        <strong>${hours(Math.round(total))}</strong>
        <small>Sur ${shifts.length} service${shifts.length > 1 ? 's' : ''}</small>
        <div class="metric-icon">${icon('clock')}</div>
      </article>
      <article>
        <span>CUMUL ${monthShortLabel(currentMonth)}</span>
        <strong>${hours(monthTotal)}</strong>
        <small>Réalisé quand renseigné, sinon planifié</small>
        <div class="metric-icon">${icon('planning')}</div>
      </article>
      <article>
        <span>ÉQUIPE MOBILISÉE</span>
        <strong>${new Set(shifts.map(s => s.employeeId)).size}<em> / ${
    state.employees.filter(e => e.active).length
  }</em></strong>
        <small>Employés actifs cette semaine</small>
        <div class="metric-icon">${icon('employees')}</div>
      </article>
      <article>
        <span>CRÉNEAUX À COUVRIR</span>
        <strong>${g.reduce((a, x) => a + x.missing, 0)}</strong>
        <small>${g.length ? `${g.length} besoin(s) restant(s)` : state.requirements.length ? 'Aucun manque détecté sur les besoins saisis' : 'Aucun besoin par poste configuré'}</small>
        <div class="metric-icon">${icon('sparkle')}</div>
      </article>
    </div>
    ${renderLegalWarningsPanel()}
    ${weekShifts().some(s => Number(s.pause || 0) > 0 && !s.pauseStart)
      ? '<p class="footnote" role="status">Couverture à confirmer : certaines pauses n’ont pas d’horaire précis et ne sont pas déduites de la couverture par créneau.</p>'
      : ''}
    ${renderStaffingAdvisorSection(diag)}
    ${renderDailyOpsPanel(todayStr)}
    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">À PLANIFIER</div><h2>Couverture des besoins</h2></div>
          <button type="button" class="text-button" data-view="planning">Voir le planning →</button>
        </div>
        ${
          g.length
            ? g
                .slice(0, 8)
                .map(
                  x => `
            <div class="list-row">
              <div class="list-icon amber">＋</div>
              <div>
                <strong>${esc(x.role)} · ${short[day(x.date)]} ${fmt(x.date)}</strong>
                <small>${clock(x.start)} – ${clock(x.end)} · ${x.missing} personne${
                    x.missing > 1 ? 's' : ''
                  }</small>
              </div>
              <button type="button" class="pill warning clickable" data-fill-gap="${addDays(x.date, Math.floor(x.start / 1440))}|${esc(
                    x.role
                  )}|${clock(x.start)}|${clock(x.end)}">＋ Affecter</button>
            </div>`
                )
                .join('')
            : `<div class="empty">
                <div class="empty-icon">✓</div>
                <strong>${
                  state.requirements.length ? 'Aucun manque détecté' : 'Définissez vos besoins'
                }</strong>
                <p>${
                  state.requirements.length
                    ? 'Vérifiez notamment les pauses non positionnées et les besoins saisis.'
                    : 'Ajoutez vos besoins par poste dans Restaurant pour suivre la couverture.'
                }</p>
              </div>`
        }
      </section>
      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">AUJOURD’HUI (${fmt(todayStr)})</div><h2>Services du jour</h2></div>
          <button type="button" class="text-button" data-action="shift">＋ Ajouter</button>
        </div>
        ${
          todayShifts.length
            ? todayShifts
                .map(
                  s => `
            <div class="setting-line">
              <span><span class="role-dot ${roleTheme(s.role)}"></span> <strong>${name(
                    eById(s.employeeId)
                  )}</strong> · ${esc(s.role)}</span>
              <strong>${esc(s.start)} – ${esc(s.end)}${
                    s.pause ? ` <small class="st-5677b9">(${s.pause}m pause)</small>` : ''
                  }</strong>
            </div>`
                )
                .join('')
            : '<div class="empty"><div class="empty-icon">◷</div><strong>Aucun service aujourd’hui</strong><p>Aucun créneau ne débute à la date du jour.</p></div>'
        }
      </section>
    </div>
    <div class="tip">
      <span>${icon('sparkle')}</span>
      <div>
        <strong>Sauvegarde & transfert inter-instances</strong>
        <p>${esc(bkp.text)}. Exportez vos données ou transférez un planning vers un autre poste en 1 clic.</p>
      </div>
      <div class="actions">
        <button type="button" class="secondary small" data-action="transfer">⇄ Autre instance</button>
        <button type="button" class="secondary small" data-action="backup">Sauvegarder (.resto)</button>
      </div>
    </div>`;
}

function renderDailyGantt(targetDate, visibleEmployees, allShifts) {
  const dayGaps = coverage(requirementsFor(state), state.shifts, targetDate, state.settings).filter(
    g => roleFilter === 'all' || g.role === roleFilter
  );
  const spanMinutes = 20 * 60; // 06:00 -> 02:00 (+1j)
  const originMin = 6 * 60;
  const ticks = Array.from({ length: 10 }, (_, i) => clock(originMin + i * 120));

  const barCoords = (startStr, endStr) => {
    let s = minutes(startStr);
    let e = minutes(endStr);
    if (e <= s) e += 1440;
    if (s < originMin && e <= originMin + 240) {
      s += 1440;
      e += 1440;
    }
    const clampedStart = Math.max(originMin, Math.min(originMin + spanMinutes, s));
    const clampedEnd = Math.max(clampedStart + 20, Math.min(originMin + spanMinutes, e));
    return {
      left: ((clampedStart - originMin) / spanMinutes) * 100,
      width: ((clampedEnd - clampedStart) / spanMinutes) * 100,
      rawS: s,
      rawE: e,
    };
  };

  return `
    ${
      dayGaps.length
        ? `<div class="panel st-de3c70">
            <strong class="st-4e4256">Renforts manquants le ${
              days[day(targetDate)]
            } ${fmt(targetDate)} :</strong>
            <div class="chip-group st-d43169">
              ${dayGaps
                .map(
                  g =>
                    `<button type="button" class="pill warning clickable" data-fill-gap="${
                      addDays(g.date, Math.floor(g.start / 1440))
                    }|${esc(g.role)}|${clock(g.start)}|${clock(g.end)}">＋ ${g.missing} ${esc(
                      g.role
                    )} (${clock(g.start)}–${clock(g.end)})</button>`
                )
                .join('')}
            </div>
          </div>`
        : ''
    }
    <div class="gantt-panel">
      <div class="gantt-grid">
        <div class="gantt-header">
          <div>ÉQUIPE (${days[day(targetDate)].toUpperCase()} ${fmt(targetDate)})</div>
          <div class="gantt-ticks">${ticks.map(t => `<span>${t}</span>`).join('')}</div>
          <div>JOUR / MOIS</div>
        </div>
        ${visibleEmployees
          .map(e => {
            const ss = allShifts.filter(
              s =>
                s.employeeId === e.id &&
                s.date === targetDate &&
                (roleFilter === 'all' || s.role === roleFilter)
            );
            const dayTotal = state.shifts
              .filter(s => s.employeeId === e.id && s.date === targetDate)
              .reduce((v, s) => v + duration(s.start, s.end, s.pause), 0);
            const mSum = monthHoursSummary(state.shifts, e.id, targetDate.slice(0, 7));
            return `
              <div class="gantt-row">
                <div>
                  <div class="person">
                    <span class="person-avatar">${esc(e.name.slice(0, 1).toUpperCase())}</span>
                    <div><strong>${name(e)}</strong><small>${esc(e.roles.join(' · '))}</small></div>
                  </div>
                </div>
                <div class="gantt-track" data-add-gantt="${e.id}|${targetDate}" title="Double-cliquez pour ajouter un service">
                  ${ss
                    .map(s => {
                      const { left, width, rawS, rawE } = barCoords(s.start, s.end);
                      let pauseHtml = '';
                      if (s.pause && s.pauseStart) {
                        let ps = minutes(s.pauseStart);
                        if (ps < rawS) ps += 1440;
                        const pLeft = Math.max(0, ((ps - rawS) / (rawE - rawS)) * 100);
                        const pWidth = Math.min(100 - pLeft, (s.pause / (rawE - rawS)) * 100);
                        pauseHtml = `<span class="gantt-pause" data-pos-left="${pLeft}" data-pos-width="${pWidth}"></span>`;
                      }
                      return `<button type="button" class="gantt-bar ${roleTheme(
                        s.role
                      )}" data-pos-left="${left}" data-pos-width="${width}" data-edit-shift="${
                        s.id
                      }" title="${esc(
                        `${s.start}–${s.end} (${s.role})${
                          s.pause ? ` · pause libre ${s.pause}m` : ''
                        }`
                      )}">
                        ${pauseHtml}
                        <strong>${esc(s.start)}–${esc(s.end)} · ${esc(s.role)}${
                        s.pause ? ` (${s.pause}m)` : ''
                      }</strong>
                      </button>`;
                    })
                    .join('')}
                </div>
                <div>${dayTotal ? hours(Math.round(dayTotal)) : '—'}<small class="st-f20630">Mois : ${hours(
              mSum.effectiveMinutes
            )}</small></div>
              </div>`;
          })
          .join('')}
      </div>
    </div>`;
}

function renderSlotPalette() {
  const slots = globalWorkSlots();
  const midiSlot = slots.find(x => isLunchShift(x.start, x.end));
  const soirSlot = slots.find(x => !isLunchShift(x.start, x.end));
  return `
    <div class="slot-palette" aria-label="Créneaux horaires prêts à glisser-déposer">
      <div class="slot-palette-items">
        <span class="slot-palette-label" title="Glissez un créneau sur une case, ou cliquez-le puis cliquez les cases">Créneaux à glisser :</span>
        ${slots
          .map((sl, idx) => {
            const key = `slot:${idx}`;
            return `<button type="button" class="palette-slot ${
              activeBrushKey === key ? 'active-brush' : ''
            }" draggable="true" data-slot-key="${key}" title="Glissez sur une case ou cliquez pour activer le pinceau rapide">
              <span class="palette-grip">⠿</span>
              <span><strong>${esc(sl.label)}</strong> ${esc(sl.start)}–${esc(sl.end)}${
              sl.pause ? ` <small class="st-dd3a86">(${sl.pause}m)</small>` : ''
            }</span>
            </button>`;
          })
          .join('')}
        ${
          midiSlot && soirSlot
            ? `<button type="button" class="palette-slot ${
                activeBrushKey === 'combo' ? 'active-brush' : ''
              }" draggable="true" data-slot-key="combo" title="Glissez sur une case pour poser Midi + Soir d’un seul geste">
                <span class="palette-grip">⠿</span>
                <span><strong>Midi + Soir</strong></span>
              </button>`
            : ''
        }
        ${
          activeBrushKey
            ? '<button type="button" class="text-button" data-clear-brush>✕ Arrêter le pinceau</button>'
            : ''
        }
      </div>
      <div class="slot-palette-actions">
        <button type="button" class="text-button" data-action="work-slots">＋ Définir les créneaux</button>
        <button type="button" class="secondary small" data-action="toggle-palette" aria-expanded="true" title="Masquer les créneaux à glisser">Masquer</button>
      </div>
    </div>`;
}

function applyPresetKeyToCell(presetKey, empId, targetDate) {
  const emp = eById(empId);
  if (!emp) return 0;
  const slots = globalWorkSlots();
  const chosenRole =
    roleFilter !== 'all' && emp.roles.includes(roleFilter)
      ? roleFilter
      : emp.roles[0] || state.roles[0];

  let toApply = [];
  if (presetKey === 'combo') {
    const midi = slots.find(x => isLunchShift(x.start, x.end));
    const soir = slots.find(x => !isLunchShift(x.start, x.end));
    if (midi) toApply.push(midi);
    if (soir && soir !== midi) toApply.push(soir);
  } else if (presetKey.startsWith('slot:')) {
    const sl = slots[Number(presetKey.slice(5))];
    if (sl) toApply.push(sl);
  }
  if (!toApply.length) return 0;

  let lunchUsed = state.shifts.some(
    x => x.employeeId === empId && x.date === targetDate && isLunchShift(x.start, x.end) && x.pause > 0
  );
  let addedCount = 0;
  for (const sl of toApply) {
    // Éviter de poser deux fois exactement le même créneau dans la même case
    const duplicateExact = state.shifts.some(
      x =>
        x.employeeId === empId &&
        x.date === targetDate &&
        x.start === sl.start &&
        x.end === sl.end
    );
    if (duplicateExact) continue;
    let pause = Number(sl.pause ?? 0);
    if (isLunchShift(sl.start, sl.end)) {
      if (lunchUsed) pause = 0;
      else if (pause > 0) lunchUsed = true;
    }
    state.shifts.push({
      id: id(),
      employeeId: empId,
      date: targetDate,
      role: chosenRole,
      start: sl.start,
      end: sl.end,
      pause,
      pauseStart: '',
    });
    addedCount++;
  }
  return addedCount;
}

function planning() {
  const shifts = weekShifts();
  const published = state.published.includes(week);
  const snapshot = state.publishedSnapshots?.[week];
  const changedSincePublication = published && snapshot ? publicationChanges(snapshot, shifts).length : 0;
  const publishedDate = state.publishedAt?.[week];
  const diag = analyzeStaffing(state, week);
  const todayStr = dateStr(new Date());
  const visibleEmployees = state.employees.filter(
    e =>
      (e.active || shifts.some(s => s.employeeId === e.id)) &&
      (roleFilter === 'all' ||
        e.roles.includes(roleFilter) ||
        shifts.some(s => s.employeeId === e.id && s.role === roleFilter))
  );
  const closuresSet = new Set((state.settings.closures || []).map(c => c.date));
  const targetDate = addDays(week, selectedDayOffset);
  const currentMonth = activeMonthStr();
  const startMonth = week.slice(0, 7);
  const endMonth = addDays(week, 6).slice(0, 7);
  const spansTwoMonths = startMonth !== endMonth;

  const wEnd = addDays(week, 7);
  const teamWeekTotalMin = Math.round(
    visibleEmployees.reduce(
      (acc, e) =>
        acc +
        state.shifts
          .filter(s => s.employeeId === e.id && s.date >= week && s.date < wEnd)
          .reduce((v, s) => v + duration(s.start, s.end, s.pause), 0),
      0
    )
  );
  const teamMonthTotalMin = visibleEmployees.reduce(
    (acc, e) => acc + monthHoursSummary(state.shifts, e.id, currentMonth).effectiveMinutes,
    0
  );

  return `
    <div class="section-top is-planning">
      <div class="actions">
        <h1 class="planning-title" title="Glissez un créneau sur le tableau, dupliquez en 1 clic (⧉) et suivez le cumul du mois en direct.">Planning<span class="accent">.</span></h1>
        ${weekbar()}
        <div class="segmented" role="tablist" aria-label="Mode d'affichage">
          <button type="button" class="${
            planningMode === 'week' ? 'active' : ''
          }" data-plan-mode="week">Semaine</button>
          <button type="button" class="${
            planningMode === 'day' ? 'active' : ''
          }" data-plan-mode="day">Journée (Frise)</button>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="secondary small" data-action="reconcile">Prévu / réalisé</button>
        <details class="planning-tools"><summary>Outils du planning</summary><div class="actions">
          <button type="button" class="secondary small" data-action="validate-actuals">Pointer le réalisé</button>
          <button type="button" class="secondary small" data-action="copy">Copier la semaine précédente</button>
          <button type="button" class="secondary small" data-action="copy-next-week">Dupliquer vers la semaine suivante</button>
          <button type="button" class="secondary small" data-action="copy-day">Dupliquer un jour</button>
          <button type="button" class="secondary small" data-action="templates">Modèles</button>
          <button type="button" class="secondary small" data-action="generate">Générer</button>
          <button type="button" class="secondary small" data-action="staffing-advisor">Diagnostic effectif</button>
          <button type="button" class="secondary small" data-action="revenue">Chiffre d’affaires</button>
          <button type="button" class="secondary small" data-action="events">Événements</button>
          <button type="button" class="secondary small" data-action="dashboard12">Tableau de bord 12 mois</button>
          <button type="button" class="secondary small" data-action="tips">Pourboires</button>
          <button type="button" class="secondary small" data-action="transfer">Transférer / exporter</button>
          <button type="button" class="secondary small" data-action="print">PDF</button>
        </div></details>
        <button type="button" class="secondary small" data-action="open-shift">À pourvoir</button>
        <button type="button" class="secondary small" data-action="publish">${state.published.includes(week) ? '✓ Publié · repasser en brouillon' : 'Publier'}</button>
        <button type="button" class="primary small" data-action="shift">${icon('plus', 'sm')} Ajouter un service</button>
      </div>
    </div>

    ${planningMode === 'week' && state.employees.length && !slotPaletteHidden ? renderSlotPalette() : ''}

    <div class="filter-bar">
      <div class="chip-group" role="group" aria-label="Filtrer par poste">
        <button type="button" class="chip ${
          roleFilter === 'all' ? 'active' : ''
        }" data-role-filter="all">Tous les postes</button>
        ${state.roles
          .map(
            r =>
              `<button type="button" class="chip ${
                roleFilter === r ? 'active' : ''
              }" data-role-filter="${esc(r)}"><span class="role-dot ${roleTheme(
                r
              )}"></span>${esc(r)}</button>`
          )
          .join('')}
      </div>
      ${
        planningMode === 'day'
          ? `<div class="chip-group">
              ${Array.from({ length: 7 }, (_, i) => {
                const d = addDays(week, i);
                return `<button type="button" class="chip ${
                  selectedDayOffset === i ? 'active' : ''
                }" data-day-offset="${i}">${short[day(d)]} ${fmt(d)}</button>`;
              }).join('')}
            </div>`
          : ''
      }
      ${
        planningMode === 'week' && state.employees.length && slotPaletteHidden
          ? '<button type="button" class="secondary small" data-action="toggle-palette" aria-expanded="false">⠿ Afficher les créneaux à glisser</button>'
          : ''
      }
    </div>

    ${
      !state.employees.length
        ? `<div class="panel empty">
            <strong>Votre équipe est vide</strong>
            <p>Ajoutez un premier employé pour commencer à construire votre planning.</p>
            <button type="button" class="primary" data-view="employees">Ajouter l’équipe</button>
          </div>`
        : planningMode === 'day'
        ? renderDailyGantt(targetDate, visibleEmployees, shifts)
        : `
    <div class="schedule-wrap">
      <table class="schedule ${activeBrushKey ? 'brush-mode' : ''}">
        <thead>
          <tr>
            <th>ÉQUIPE</th>
            ${Array.from({ length: 7 }, (_, i) => {
              const d = addDays(week, i);
              const isToday = d === todayStr;
              const isClosed = closuresSet.has(d);
              return `<th class="${isToday ? 'is-today' : ''}">
                ${short[day(d)].toUpperCase()} ${
                isToday ? '<span class="today-tag">AUJOURD’HUI</span>' : ''
              }
                <strong>
                  <span>${fmt(d)} ${
                isClosed ? '<span class="pill muted">Fermé</span>' : ''
              }${holidayName(d) ? ` <span class="pill holiday" title="${esc(holidayName(d))}">Férié</span>` : ''}${(state.events || [])
                .filter(ev => ev.date === d)
                .map(ev => ` <span class="pill event" title="${esc(ev.label)}${ev.count ? ` · +${ev.count} ${esc(ev.role)} ${esc(ev.start)}–${esc(ev.end)}` : ''}">${esc(ev.label)}</span>`)
                .join('')}</span>
                  <button type="button" class="day-head-btn" data-copy-this-day="${d}" title="Dupliquer toute la journée du ${fmt(
                d
              )} vers d’autres jours" aria-label="Dupliquer la journée du ${fmt(d)}">⧉</button>
                </strong>
              </th>`;
            }).join('')}
            <th>TOTAL SEM.</th>
            <th class="month-col">
              CUMUL ${monthShortLabel(currentMonth)}
              ${
                spansTwoMonths
                  ? `<div class="st-d3e0fe">
                      <button type="button" class="mini-action" data-month-pick="${startMonth}">${monthShortLabel(
                      startMonth
                    )}</button>
                      <button type="button" class="mini-action" data-month-pick="${endMonth}">${monthShortLabel(
                      endMonth
                    )}</button>
                    </div>`
                  : `<strong>Mois en cours</strong>`
              }
            </th>
          </tr>
        </thead>
        <tbody>
          ${visibleEmployees
            .map(e => {
              const totalMin = Math.round(
                state.shifts
                  .filter(s => s.employeeId === e.id && s.date >= week && s.date < wEnd)
                  .reduce((v, s) => v + duration(s.start, s.end, s.pause), 0)
              );
              const isOver =
                e.contractType !== 'extra' &&
                Number(e.contractHours) > 0 &&
                totalMin > Number(e.contractHours) * 60;
              const mSum = monthHoursSummary(state.shifts, e.id, currentMonth);
              const monthlyContractMin =
                e.contractType === 'extra'
                  ? 0
                  : Math.round(((Number(e.contractHours || 0) * 52) / 12) * 60);
              const isMonthOver =
                monthlyContractMin > 0 && mSum.effectiveMinutes > monthlyContractMin;
              const hasCustomSlots = Array.isArray(e.workSlots) && e.workSlots.length > 0;
              return `
              <tr>
                <th>
                  <div class="person" title="${esc(e.roles.join(' · '))}">
                    <span class="person-avatar">${esc(e.name.slice(0, 1).toUpperCase())}</span>
                    <div>
                      <strong>${name(e)}</strong>
                      <small>${esc(e.roles.join(' · '))}${
                e.contractType === 'extra'
                  ? ' · Extra'
                  : e.contractType === 'apprentice'
                  ? ' · Apprenti'
                  : ''
              }</small>
                      <div class="person-actions">
                        <button type="button" class="mini-action" data-apply-emp-slots="${
                          e.id
                        }" title="Appliquer ses plages horaires travaillées (${
                hasCustomSlots ? 'individuelles' : 'globales'
              }) sur plusieurs jours" aria-label="Plages types">⚡</button>
                      </div>
                    </div>
                  </div>
                </th>
                ${Array.from({ length: 7 }, (_, i) => {
                  const d = addDays(week, i);
                  const isToday = d === todayStr;
                  const availInfo = isDayAvailable(e, d, state.absences, state.settings);
                  const ss = shifts
                    .filter(
                      s =>
                        s.employeeId === e.id &&
                        s.date === d &&
                        (roleFilter === 'all' || s.role === roleFilter)
                    )
                    .sort((a, b) => a.start.localeCompare(b.start));
                  const cellCls = [
                    isToday ? 'is-today' : '',
                    availInfo.reason === 'unavailable' ? 'cell-unavailable' : '',
                    availInfo.reason === 'closure' ? 'cell-closed' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return `<td class="${cellCls}" data-drop-cell="${e.id}|${d}">
                    ${
                      availInfo.reason === 'absence'
                        ? `<span class="pill warning st-a58b07">${esc(
                            absenceTypeLabel(
                              state.absences.find(a => a.employeeId === e.id && a.start <= d && a.end >= d)?.type
                            )
                          )}</span>`
                        : ''
                    }
                    ${ss
                      .map(s => {
                        const shiftErrs = checkShift(
                          s,
                          e,
                          state.shifts,
                          state.absences,
                          state.settings
                        ).filter(m => LEGAL_TIME_MESSAGES.has(m));
                        const cardState = shiftErrs.length ? 'shift-warn' : '';
                        const tooltip = shiftErrs.length
                          ? `${s.start}–${s.end} (${s.role}) — ${shiftErrs.join(' · ')}`
                          : `${s.start}–${s.end} (${s.role})${
                              s.pause ? ` · pause libre ${s.pause} min` : ''
                            }`;
                        return `<button type="button" class="shift ${roleTheme(
                          s.role
                        )} ${cardState}" draggable="true" data-shift-drag="${
                          s.id
                        }" data-edit-shift="${s.id}" title="${esc(tooltip)}">
                          <span class="shift-top">
                            <strong>${esc(s.start)}–<wbr>${esc(s.end)}</strong>
                            <span class="st-ff0d4c">
                              ${
                                shiftErrs.length
                                  ? '<span class="shift-flag warn">!</span>'
                                  : s.actualVerified
                                  ? '<span class="shift-flag ok">✓</span>'
                                  : ''
                              }
                              <span class="quick-del" data-quick-del="${
                                s.id
                              }" title="Retirer ce service">×</span>
                            </span>
                          </span>
                          <small>
                            <span>${esc(s.role)}</span>
                            ${s.pause ? `<span>⏸ ${s.pause}m</span>` : ''}
                          </small>
                        </button>`;
                      })
                      .join('')}
                    <div class="cell-actions">
                      <button type="button" class="add-cell" data-cell="${
                        e.id
                      }|${d}" aria-label="Ajouter un service pour ${esc(e.name)} le ${fmt(d)}" title="Ajouter un service">＋</button>
                      ${
                        ss.length
                          ? `<button type="button" class="dup-cell-btn" data-dup-emp-day="${
                              e.id
                            }|${d}" title="Dupliquer les horaires de ${esc(
                              e.name
                            )} du ${fmt(d)} sur d’autres jours" aria-label="Dupliquer les horaires de ${esc(e.name)} du ${fmt(d)}">⧉</button>`
                          : ''
                      }
                    </div>
                  </td>`;
                }).join('')}
                <td class="total">
                  <span class="${isOver ? 'over' : ''}">${hours(totalMin)}</span>
                  <small>${
                    e.contractType === 'extra' ? 'Extra' : `/ ${e.contractHours} h`
                  }</small>
                </td>
                <td class="total month-col">
                  <span class="${isMonthOver ? 'over' : ''}">${hours(mSum.effectiveMinutes)}</span>
                  <small>Réalisé ${hours(mSum.actualMinutes)} · prévu ${hours(mSum.plannedMinutes)}</small>
                  <small>Cumul mixte${e.contractType === 'extra' ? '' : ` / ${Math.round(monthlyContractMin / 60)} h mois`}</small>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
        <tfoot>
          <tr>
            <th>Total équipe (${visibleEmployees.length})</th>
            ${Array.from({ length: 7 }, (_, i) => {
              const d = addDays(week, i);
              const daySum = Math.round(
                visibleEmployees.reduce(
                  (acc, e) =>
                    acc +
                    state.shifts
                      .filter(s => s.employeeId === e.id && s.date === d)
                      .reduce((v, s) => v + duration(s.start, s.end, s.pause), 0),
                  0
                )
              );
              return `<td>${daySum ? hours(daySum) : '—'}</td>`;
            }).join('')}
            <td>${hours(teamWeekTotalMin)}</td>
            <td class="month-col">${hours(teamMonthTotalMin)}</td>
          </tr>
          ${hasLaborCost(visibleEmployees) ? renderCostRow(visibleEmployees, week, currentMonth) : ''}
          ${hasLaborCost(state.employees) ? renderRatioRow(week, currentMonth) : ''}
        </tfoot>
      </table>
    </div>`
    }
    ${state.employees.length ? renderCoverageByDay(closuresSet) : ''}
    ${renderOpenShifts()}
    ${
      diag.configured && (diag.missingStaffCount > 0 || diag.overtimeNeededMinutes > 0)
        ? `<div class="advisor-banner ${
            diag.minimumLegalStaffMissing > 0 || diag.unabsorbableMinutes > 0 ? 'is-critical' : ''
          }" role="status">
            <span><strong>Effectif & heures supplémentaires :</strong> ${
              diag.missingStaffCount > 0
                ? `+${diag.missingStaffCount} personne(s) recommandée(s) hors h. sup.`
                : ''
            } ${
            diag.overtimeNeededMinutes > 0
              ? `Sans renfort : ${hours(diag.overtimeNeededMinutes)} d’heures sup. à couvrir (${
                  diag.canCoverWithOvertimeLegally
                    ? 'potentiellement absorbables, à vérifier'
                    : `max ${hours(diag.absorbableOvertimeMinutes)} selon les hypothèses du modèle`
                }).`
              : ''
          }</span>
            <button type="button" class="secondary small" data-action="staffing-advisor">Détail</button>
          </div>`
        : ''
    }
    ${published ? `<p class="footnote" role="status">Publié sur cet ordinateur${publishedDate ? ` le ${esc(new Date(publishedDate).toLocaleString('fr-FR'))}` : ''}. ${snapshot ? (changedSincePublication ? `${changedSincePublication} modification(s) de service depuis la publication.` : 'Aucune modification de service depuis la publication.') : 'Version publiée précédente indisponible.'}</p>` : ''}
    <p class="footnote">Astuce : cliquez sur <strong>⚡ Plages types</strong> sous un salarié pour remplir sa semaine, sur <strong>⧉</strong> dans une case pour dupliquer les horaires d’une personne, ou sur <strong>⧉</strong> en haut d’une colonne pour dupliquer un jour entier.</p>`;
}

function employees() {
  return `
    <div class="page-head">
      <div>
        <div class="eyebrow">LES PERSONNES DERRIÈRE LE SERVICE</div>
        <h1>Votre équipe<span class="accent">.</span></h1>
        <p>Contrats, disponibilités, heures réalisées et bilans mensuels.</p>
      </div>
      <div class="actions">
        <button type="button" class="secondary" data-action="staffing-advisor">Diagnostic effectif</button>
        <button type="button" class="secondary" data-action="validate-actuals">${icon(
          'check',
          'sm'
        )} Pointer le réalisé</button>
        <button type="button" class="secondary" data-action="monthly">Bilan mensuel & Paie</button>
        <button type="button" class="primary" data-action="employee">${icon(
          'plus',
          'sm'
        )} Ajouter un employé</button>
      </div>
    </div>
    <div class="section-top">
      <div>
        <div class="eyebrow">MEMBRES DE L’ÉQUIPE</div>
        <h2>${state.employees.filter(e => e.active).length} employé(s) actif(s)</h2>
      </div>
      ${weekbar()}
    </div>
    <div class="employee-list">
      ${
        state.employees
          .map(e => {
            const shifts = weekShifts().filter(s => s.employeeId === e.id);
            const planned = Math.round(
              shifts.reduce((a, s) => a + duration(s.start, s.end, s.pause), 0)
            );
            const actual = Math.round(
              shifts
                .filter(s => s.actualStart && s.actualEnd)
                .reduce((a, s) => a + duration(s.actualStart, s.actualEnd, s.actualPause), 0)
            );
            const typeLabel = CONTRACT_TYPES[e.contractType || 'fulltime'];
            return `
            <article class="employee-row">
              <div class="person">
                <span class="person-avatar large">${esc(e.name.slice(0, 1).toUpperCase())}</span>
                <div>
                  <strong>${name(e)} ${
              !e.active ? '<span class="pill muted">Désactivé</span>' : ''
            }</strong>
                  <small>${esc(e.roles.join(' · ') || 'Aucun poste')} · ${esc(typeLabel)}</small>
                </div>
              </div>
              <div>
                <span>CONTRAT</span>
                <strong>${
                  e.contractType === 'extra' ? 'Vacation (Extra)' : `${e.contractHours} h / sem.`
                }</strong>
              </div>
              <div>
                <span>PLANIFIÉ</span>
                <strong>${hours(planned)}</strong>
              </div>
              <div>
                <span>RÉALISÉ</span>
                <strong>${hours(actual)}</strong>
                <small>${shifts.filter(s => s.actualStart && s.actualEnd).length}/${
              shifts.length
            } saisis</small>
              </div>
              <div class="row-actions">
                <button type="button" class="secondary small" data-employee-view="${
                  e.id
                }">Fiche & PDF</button>
                <button type="button" class="icon" data-edit-employee="${
                  e.id
                }" title="Modifier" aria-label="Modifier">${icon('edit', 'sm')}</button>
              </div>
            </article>`;
          })
          .join('') ||
        '<div class="panel empty"><strong>Bienvenue dans votre espace équipe</strong><p>Ajoutez les membres de votre équipe pour configurer leurs contrats et disponibilités.</p></div>'
      }
    </div>`;
}

function settings() {
  const bkp = backupStatusInfo();
  const sortedOpening = [...state.settings.opening].sort(
    (a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) || a.start.localeCompare(b.start)
  );
  const sortedReqs = [...state.requirements].sort(
    (a, b) =>
      ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) ||
      a.start.localeCompare(b.start) ||
      a.role.localeCompare(b.role)
  );
  const sortedClosures = [...(state.settings.closures || [])].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const sortedAbsences = [...state.absences].sort((a, b) => b.start.localeCompare(a.start));

  return `
    <div class="page-head">
      <div>
        <div class="eyebrow">LES BASES DE VOTRE ORGANISATION</div>
        <h1>Restaurant<span class="accent">.</span></h1>
        <p>Configurez les règles HCR, les postes, les ouvertures et la sécurité de vos données.</p>
      </div>
      <div class="actions">
        <button type="button" class="secondary" data-action="transfer">⇄ Autre instance</button>
        <button type="button" class="secondary" data-action="password">Changer le mot de passe</button>
        <button type="button" class="primary" data-action="backup">Sauvegarder (.resto)</button>
      </div>
    </div>
    <div class="settings-grid">
      ${renderPayrollPanel()}
      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">PARAMÈTRES GÉNÉRAUX & HCR</div><h2>Votre établissement</h2></div>
          <button type="button" class="text-button" data-action="general">Modifier</button>
        </div>
        <div class="setting-line"><span>Nom du restaurant</span><strong>${esc(
          state.settings.name
        )}</strong></div>
        <div class="setting-line"><span>Repos quotidien minimal</span><strong>${esc(
          state.settings.minRestHours
        )} heures</strong></div>
        <div class="setting-line"><span>Amplitude journalière maximale</span><strong>${esc(
          state.settings.maxAmplitudeHours ?? 13
        )} heures</strong></div>
        <div class="setting-line"><span>Effectif minimal simultané à l’ouverture</span><strong>${esc(
          state.settings.minOpeningStaff ?? 1
        )} pers.</strong></div>
        <p class="footnote">En convention HCR : repos minimal de 11 h (12 h mineurs), amplitude max 13 h, plafond 48 h/sem. et 6 j/7.</p>
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">PLAGES TRAVAILLÉES & PAUSES</div><h2>Services types (global)</h2></div>
          <button type="button" class="text-button" data-action="work-slots">Configurer</button>
        </div>
        <div class="setting-line"><span>Pause par défaut le midi (horaire libre)</span><strong>${esc(
          state.settings.lunchBreakMinutes ?? 30
        )} min</strong></div>
        <div class="setting-line"><span>Pause par défaut le soir</span><strong>${esc(
          state.settings.dinnerBreakMinutes ?? 0
        )} min</strong></div>
        ${globalWorkSlots()
          .map(
            sl =>
              `<div class="setting-line"><span><strong>${esc(sl.label)}</strong> · ${esc(
                sl.start
              )} – ${esc(sl.end)}</span><small class="st-1386d5">${
                sl.pause ? `Pause ${sl.pause} min` : 'Sans pause'
              }</small></div>`
          )
          .join('')}
        <p class="footnote">Chaque employé peut aussi avoir ses propres plages travaillées dans sa fiche individuelle.</p>
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">VOS MÉTIERS & COULEURS</div><h2>Postes</h2></div>
          <button type="button" class="text-button" data-action="roles">Gérer & colorer</button>
        </div>
        <div class="tags">${state.roles
          .map(r => `<span class="tag-pill ${roleTheme(r)}">${esc(r)}</span>`)
          .join('')}</div>
        <p class="footnote">Renommer un poste met automatiquement à jour toute l’équipe et les services associés.</p>
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">HORAIRES HABITUELS</div><h2>Ouverture au public</h2></div>
          <button type="button" class="text-button" data-action="opening">＋ Ajouter</button>
        </div>
        ${
          sortedOpening.length
            ? sortedOpening
                .map(
                  x => `
            <div class="setting-line">
              <span><strong>${days[x.weekday]}</strong> · ${esc(x.start)} – ${esc(x.end)}</span>
              <div class="setting-actions">
                <button type="button" class="icon" data-edit-opening="${
                  x.id
                }" aria-label="Modifier">${icon('edit', 'sm')}</button>
                <button type="button" class="icon" data-remove-opening="${
                  x.id
                }" aria-label="Supprimer">×</button>
              </div>
            </div>`
                )
                .join('')
            : '<p class="footnote">Ajoutez vos plages d’ouverture (une marge de 1h30 est tolérée pour la mise en place et la clôture).</p>'
        }
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">EFFECTIFS CIBLES</div><h2>Besoins par service</h2></div>
          <button type="button" class="text-button" data-action="requirement">＋ Ajouter</button>
        </div>
        ${
          sortedReqs.length
            ? sortedReqs
                .map(
                  x => `
            <div class="setting-line">
              <span><strong>${days[x.weekday]}</strong> · <span class="role-dot ${roleTheme(
                    x.role
                  )}"></span> ${esc(x.role)}<small>${esc(x.start)} – ${esc(x.end)}</small></span>
              <div class="setting-actions">
                <strong>${x.count} pers.</strong>
                <button type="button" class="icon" data-edit-req="${
                  x.id
                }" aria-label="Modifier">${icon('edit', 'sm')}</button>
                <button type="button" class="icon" data-remove-req="${
                  x.id
                }" aria-label="Supprimer">×</button>
              </div>
            </div>`
                )
                .join('')
            : '<p class="footnote">Indiquez le nombre de personnes nécessaires par poste et créneau.</p>'
        }
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">JOURS EXCEPTIONNELS</div><h2>Fermetures</h2></div>
          <button type="button" class="text-button" data-action="closure">＋ Ajouter</button>
        </div>
        ${
          sortedClosures.length
            ? sortedClosures
                .map(
                  x => `
            <div class="setting-line">
              <span><strong>${fmt(x.date)} ${x.date.slice(0, 4)}</strong> · ${esc(x.reason)}</span>
              <div class="setting-actions">
                <button type="button" class="icon" data-edit-closure="${
                  x.id
                }" aria-label="Modifier">${icon('edit', 'sm')}</button>
                <button type="button" class="icon" data-remove-closure="${
                  x.id
                }" aria-label="Supprimer">×</button>
              </div>
            </div>`
                )
                .join('')
            : '<p class="footnote">Aucune fermeture exceptionnelle programmée.</p>'
        }
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">CONGÉS ET INDISPONIBILITÉS</div><h2>Absences</h2></div>
          <button type="button" class="text-button" data-action="absence">＋ Ajouter</button>
        </div>
        ${
          sortedAbsences.length
            ? sortedAbsences
                .map(
                  x => `
            <div class="setting-line">
              <span><strong>${name(eById(x.employeeId))}</strong><small>${fmt(x.start)} – ${fmt(
                    x.end
                  )} · ${esc(absenceTypeLabel(x.type))}${x.reason ? ` · ${esc(x.reason)}` : ''}</small></span>
              <div class="setting-actions">
                <button type="button" class="icon" data-edit-absence="${
                  x.id
                }" aria-label="Modifier">${icon('edit', 'sm')}</button>
                <button type="button" class="icon" data-remove-absence="${
                  x.id
                }" aria-label="Supprimer">×</button>
              </div>
            </div>`
                )
                .join('')
            : '<p class="footnote">Aucune absence enregistrée.</p>'
        }
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">TRAÇABILITÉ</div><h2>Historique des services</h2></div>
          <button type="button" class="text-button" data-action="history">Consulter (${
            (state.history || []).length
          })</button>
        </div>
        <p class="footnote">Les ajouts, modifications et suppressions de services sont horodatés localement sur cet appareil.</p>
      </section>

      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">SÉCURITÉ DES DONNÉES</div><h2>Sauvegarde & Restauration</h2></div>
          <span class="pill ${bkp.overdue ? 'warning' : 'success'}">${
    bkp.overdue ? 'À sauvegarder' : 'À jour'
  }</span>
        </div>
        <p class="footnote">${esc(bkp.text)}. ${
    STATIC_MODE
      ? 'Vos données sont chiffrées en AES-256-GCM sur cet ordinateur, avec rotation automatique locale. Les exports PDF et CSV ne sont pas chiffrés.'
      : 'Les données sont stockées localement sur cet ordinateur.'
  }</p>
        <div class="actions st-002535">
          <button type="button" class="secondary small" data-action="transfer">⇄ Transférer vers une autre instance</button>
          <button type="button" class="secondary small" data-action="backup">Sauvegarde locale (.resto)</button>
          <button type="button" class="secondary small" data-action="password">Modifier le mot de passe</button>
          ${STATIC_MODE ? '<button type="button" class="secondary small" data-action="recovery-key">Clé de secours</button>' : ''}
        </div>
        <label class="file-label">Importer une sauvegarde (.resto ou .json)<input id="restore" type="file" accept=".resto,.json,application/json"></label>
      </section>
      ${renderUpdatePanel()}
    </div>`;
}

function legal() {
  return `
    <div class="page-head">
      <div>
        <div class="eyebrow">INFORMATIONS ET PROTECTION DES DONNÉES</div>
        <h1>Informations légales<span class="accent">.</span></h1>
        <p>Informations relatives à l’utilisation locale de RestoPlanning.</p>
      </div>
    </div>
    <div class="legal-content panel">
      <h2>Droits d’auteur et édition logicielle</h2>
      <p><strong>${esc(COPYRIGHT_SIGNATURE)}</strong></p>
      <p>Pour toute licence ou accompagnement : <strong>contact@access-ia.pro</strong> · <strong>06 51 89 39 81</strong>.</p>
      <h2>Responsable du traitement (établissement utilisateur)</h2>
      <p>Les informations propres à l’établissement exploitant doivent être tenues à jour : identité ou raison sociale, adresse et moyen de contact.</p>
      <h2>Données du personnel</h2>
      <p>L’application permet au responsable du restaurant d’enregistrer les informations nécessaires aux plannings : nom, type de contrat, postes, disponibilités, absences, horaires et heures contractuelles ou réalisées. Évitez de saisir des informations médicales ou d’autres données sensibles dans les motifs d’absence.</p>
      <p>Ces informations sont enregistrées exclusivement sur l’appareil utilisé. Dans l’application de bureau elles sont chiffrées (AES-256-GCM, PBKDF2-SHA-256) sur cet ordinateur ; les données ne sont ni synchronisées ni partagées en ligne. Les sauvegardes et exports créés par le responsable contiennent également ces données ; leur protection et leur conservation lui incombent.</p>
      <h2>Information et droits des personnes</h2>
      <p>L’employeur doit déterminer les bases légales et durées de conservation applicables, informer les salariés, tenir son registre de traitement et leur permettre d’exercer leurs droits conformément aux référentiels de la CNIL.</p>
      <h2>Utilisation et limites métier</h2>
      <p>Les scénarios et alertes HCR (repos quotidien, amplitude, coupures, pauses, repos hebdomadaire, estimation des repas) sont des outils d’aide à la décision. Ils ne remplacent pas la vérification des contrats, avenants et accords collectifs applicables, et ne constituent pas un logiciel de paie certifié.</p>
      <h2>Session</h2>
      <p>${
        STATIC_MODE
          ? 'L’application de bureau ne crée pas de cookie de session ; la clé de déchiffrement reste uniquement en mémoire vive jusqu’à la fermeture ou la déconnexion.'
          : 'Un cookie de session strictement nécessaire maintient la connexion du responsable ; il expire après douze heures ou à la déconnexion.'
      } ${STATIC_MODE ? 'Aucun outil de mesure d’audience n’est intégré. Une fois par semaine, l’application de bureau consulte la liste publique des versions RestoPlanning (GitHub) pour proposer les mises à jour ; aucune donnée n’est transmise.' : 'Aucun outil de mesure d’audience ni appel réseau n’est intégré.'}</p>
    </div>`;
}

// Mises à jour : application de bureau (Electron) ou édition web installable (PWA).
function updatesApi() {
  return globalThis.restoDesktop?.updates || globalThis.restoWeb?.updates || null;
}
const isWebEdition = () => !globalThis.restoDesktop?.updates && Boolean(globalThis.restoWeb?.updates);

function startUpdateCheck(force = false) {
  const api = updatesApi();
  if (!api || (updateCheckStarted && !force)) return;
  if (!updateCheckStarted) {
    api.onProgress(p => {
      if (!updateBusy) return;
      const label = `Téléchargement ${Math.round(p * 100)} %`;
      if (label !== updateBusy) {
        updateBusy = label;
        render();
      }
    });
  }
  updateCheckStarted = true;
  api
    .check(force)
    .then(res => {
      updateInfo = res;
      if (res?.installError) toast(res.installError, 'warn');
      if (force) {
        if (res?.status === 'available') toast(`Version ${res.version} disponible.`);
        else if (res?.status === 'uptodate') toast('RestoPlanning est à jour.');
        else toast('Vérification impossible pour le moment (connexion indisponible ?).', 'warn');
      }
      if (state) render();
    })
    .catch(() => {});
}

function renderUpdateBanner() {
  if (!updateInfo || updateInfo.status !== 'available' || updateDismissed) return '';
  const date = updateInfo.date ? ` du ${esc(new Date(updateInfo.date).toLocaleDateString('fr-FR'))}` : '';
  return `<div class="notice update-notice" role="status"><span><strong>Nouvelle version ${esc(
    updateInfo.version
  )}${date} disponible.</strong> Une copie de vos données chiffrées est faite avant l’installation, puis l’application redémarre.</span><span class="actions">${
    updateBusy
      ? `<span class="pill">${esc(updateBusy)}</span>`
      : '<button type="button" class="primary small" data-action="update-install">Mettre à jour</button><button type="button" class="secondary small" data-action="update-later">Plus tard</button>'
  }</span></div>`;
}

function renderUpdatePanel() {
  if (!updatesApi()) return '';
  const info = updateInfo || {};
  const current = info.current || edition.version || '';
  const status =
    info.status === 'available'
      ? `<span class="pill warning">Version ${esc(info.version)} disponible</span>`
      : info.status === 'uptodate'
      ? '<span class="pill success">À jour</span>'
      : info.status === 'error'
      ? '<span class="pill muted">Non vérifié</span>'
      : info.status === 'invalid' && info.reason === 'signature'
      ? '<span class="pill warning" title="La version publiée n’est pas signée par l’éditeur : elle n’est pas installée.">Version non signée ignorée</span>'
      : '';
  return `
      <section class="panel">
        <div class="panel-title">
          <div><div class="eyebrow">LOGICIEL</div><h2>Mises à jour</h2></div>
          ${status}
        </div>
        ${info.installError ? `<p class="footnote" role="alert"><strong>${esc(info.installError)}</strong></p>` : ''}
        <p class="footnote">Version installée : ${esc(current || '—')}${edition.demo ? ' (édition Démo)' : ''}. ${
          isWebEdition()
            ? 'À chaque ouverture, l’application vérifie si une nouvelle version est publiée et propose de l’installer ; vos données restent chiffrées dans ce navigateur et ne sont jamais transmises.'
            : 'Une fois par semaine, l’application consulte la liste publique des versions RestoPlanning sur GitHub et propose l’installation ; aucune donnée n’est transmise.'
        }</p>
        <div class="actions st-002535">
          <button type="button" class="secondary small" data-action="update-check">Rechercher maintenant</button>
          ${info.status === 'available' && !updateBusy ? '<button type="button" class="primary small" data-action="update-install">Mettre à jour</button>' : ''}
        </div>
      </section>`;
}

// Positions calculées (frise) : appliquées par le DOM, autorisé par la CSP, au lieu d'attributs style.
function applyPositions(root) {
  root?.querySelectorAll?.('[data-pos-left]').forEach(el => {
    el.style.left = `${Number(el.dataset.posLeft)}%`;
    el.style.width = `${Number(el.dataset.posWidth)}%`;
  });
}

function render() {
  if (!state) return;
  if (!idleTimer) armAutoLock();
  startUpdateCheck();
  app.innerHTML = layout({ dashboard, planning, employees, settings, legal }[view]());
  applyPositions(app);
  if (view === 'planning' && typeof globalThis.requestAnimationFrame === 'function') {
    globalThis.requestAnimationFrame(fitPlanningGrid);
  }
}

/**
 * Ajuste la hauteur des lignes du planning pour qu'il occupe la hauteur de l'écran :
 * lignes plus hautes quand il y a de la place, jamais en dessous de 46 px.
 */
function fitPlanningGrid() {
  try {
    const table = app.querySelector?.('table.schedule');
    const wrap = table?.closest?.('.schedule-wrap');
    const rows = table?.tBodies?.[0]?.rows?.length || 0;
    if (!table || !wrap || !rows) return;
    const top = wrap.getBoundingClientRect().top + (globalThis.scrollY || 0);
    const head = table.tHead?.offsetHeight || 40;
    const foot = table.tFoot?.offsetHeight || 30;
    const available = (globalThis.innerHeight || 800) - top - head - foot - 14;
    // Nombre maximal de services dans une même case : il fixe la hauteur utile d'une ligne.
    let perCell = 1;
    for (const td of table.tBodies[0].querySelectorAll('td[data-drop-cell]')) {
      perCell = Math.max(perCell, td.querySelectorAll('.shift').length);
    }
    // Hauteur réelle d'une carte d'une ligne (horaire), mesurée sans le mode « aéré ».
    table.classList.remove('is-roomy');
    const card = table.querySelector('.shift');
    const cardH = (card?.offsetHeight || 22) + 3;
    const compactNeed = perCell * cardH + 10;
    const roomyNeed = perCell * (cardH + 22) + 10; // carte de deux lignes (horaire + poste)
    const rowHeight = Math.max(46, compactNeed, Math.min(110, Math.floor(available / rows)));
    table.style.setProperty('--plan-row-h', `${rowHeight}px`);
    table.classList.toggle('is-roomy', rowHeight >= roomyNeed);
  } catch {
    // Mise en page par défaut
  }
}

let fitTimer = null;
globalThis.addEventListener?.('resize', () => {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (view === 'planning') fitPlanningGrid();
  }, 120);
});

function availabilityRow(i, p = { start: '09:00', end: '15:00' }) {
  return `<div class="availability-row"><input type="time" name="start${i}" value="${esc(
    p.start
  )}" required aria-label="Début de disponibilité"><span>à</span><input type="time" name="end${i}" value="${esc(
    p.end
  )}" required aria-label="Fin de disponibilité"><button type="button" class="icon remove-availability" aria-label="Supprimer cette plage">×</button></div>`;
}

function workSlotRowHtml(sl = { label: 'Service Midi', start: '11:30', end: '15:00', pause: 30 }) {
  return `<div class="workslot-row">
    <input type="text" name="wsLabel" value="${esc(
      sl.label || ''
    )}" placeholder="Nom (ex. Midi)" required maxlength="50">
    <input type="time" name="wsStart" value="${esc(sl.start || '11:30')}" required aria-label="Début">
    <input type="time" name="wsEnd" value="${esc(sl.end || '15:00')}" required aria-label="Fin">
    <input type="number" name="wsPause" value="${esc(
      sl.pause ?? 0
    )}" min="0" max="300" required title="Pause en minutes (sans heure fixe)" placeholder="Pause">
    <button type="button" class="icon remove-workslot" aria-label="Supprimer cette plage">×</button>
  </div>`;
}

function employeeForm(e = {}) {
  const availability =
    e.availability ||
    Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        i,
        i === 0 || i === 6 ? [] : [{ start: '09:00', end: '23:00' }],
      ])
    );
  const cType = e.contractType || 'fulltime';
  open(
    e.id ? 'Modifier l’employé' : 'Ajouter un employé',
    `<form id="employee-form">
      <div class="form-grid">
        ${input('Nom complet', 'name', e.name, 'text', 'required maxlength="100"')}
        ${select(
          'Type de contrat',
          'contractType',
          Object.entries(CONTRACT_TYPES)
            .map(([k, lbl]) => opt(k, lbl, k === cType))
            .join('')
        )}
        ${select('Tranche d’âge', 'ageGroup',
          opt('unknown', 'Non renseignée', !e.ageGroup || e.ageGroup === 'unknown') +
          opt('adult', '18 ans ou plus', e.ageGroup === 'adult') +
          opt('minor', 'Moins de 18 ans', e.ageGroup === 'minor'))}
        ${input(
          'Heures contractuelles / semaine',
          'contractHours',
          e.contractHours ?? (cType === 'extra' ? 0 : 35),
          'number',
          'required min="0" max="168" step="0.25"'
        )}
        ${input(
          'Maximum par jour (heures, HCR : 11h30 Salle / 11h Cuisine)',
          'maxDaily',
          e.maxDaily ?? hcrDefaultMaxDailyHours({ ...e, contractType: cType }),
          'number',
          'required min="0.25" max="24" step="0.25"'
        )}
        ${input(
          'Maximum par semaine (heures)',
          'maxWeekly',
          e.maxWeekly ?? (cType === 'apprentice' ? 35 : 48),
          'number',
          'required min="0.25" max="168" step="0.25"'
        )}
        ${input(
          'Congés payés : solde au (date de départ du compteur)',
          'cpStartDate',
          e.cpStartDate ?? '',
          'date',
          ''
        )}
        ${input(
          'Congés payés : solde à cette date (jours)',
          'cpStartBalance',
          e.cpStartBalance ?? '',
          'number',
          'min="0" max="100" step="0.5"'
        )}
        ${input('Fin de période d’essai', 'trialEndDate', e.trialEndDate ?? '', 'date', '')}
        ${input('Fin de contrat (CDD, saisonnier)', 'contractEndDate', e.contractEndDate ?? '', 'date', '')}
        ${input('Prochaine visite médicale', 'medicalVisitDate', e.medicalVisitDate ?? '', 'date', '')}
        ${input('Formation à suivre (intitulé)', 'trainingLabel', e.trainingLabel ?? '', 'text', 'maxlength="80" placeholder="HACCP, permis d’exploitation…"')}
        ${input('Formation : date limite', 'trainingDate', e.trainingDate ?? '', 'date', '')}
        ${input(
          'Taux horaire brut (€, facultatif — pour le coût estimé)',
          'hourlyRate',
          e.hourlyRate ?? '',
          'number',
          'min="0" max="1000" step="0.01" inputmode="decimal"'
        )}
      </div>
      <p class="footnote">Pour un apprenti dont l’âge n’est pas renseigné, des limites prudentes sont utilisées. La formation et les règles particulières aux moins de 16 ans doivent être vérifiées séparément.</p>
      <label class="st-002535">Postes maîtrisés</label>
      <div class="checks">${state.roles
        .map(
          r =>
            `<label><input type="checkbox" name="roles" value="${esc(r)}" ${
              (e.roles || []).includes(r) ? 'checked' : ''
            }> ${esc(r)}</label>`
        )
        .join('')}</div>

      <label>Plages horaires travaillées individuelles (facultatif)</label>
      <p class="footnote st-87f012">Définissez les horaires types propres à ce salarié (pause libre de ${
        state.settings.lunchBreakMinutes ?? 30
      } min le midi par défaut). Si vide, les plages globales du restaurant sont utilisées.</p>
      <div class="availability-toolbar">
        <button type="button" class="chip" data-emp-ws="global">＋ Copier plages globales</button>
        <button type="button" class="chip" data-emp-ws="midi">＋ Plage Midi (${
          state.settings.lunchBreakMinutes ?? 30
        }m pause)</button>
        <button type="button" class="chip" data-emp-ws="soir">＋ Plage Soir (${
          state.settings.dinnerBreakMinutes ?? 0
        }m pause)</button>
        <button type="button" class="chip" data-emp-ws="clear">Utiliser le global (vider)</button>
      </div>
      <div id="emp-workslots" class="workslot-editor">
        ${(e.workSlots || []).map(sl => workSlotRowHtml(sl)).join('')}
      </div>

      <label>Disponibilités habituelles</label>
      <div class="availability-toolbar">
        <button type="button" class="chip" data-avail-preset="copy-mon-fri">Copier Lundi → Lun–Ven</button>
        <button type="button" class="chip" data-avail-preset="copy-all">Copier Lundi → 7 jours</button>
        <button type="button" class="chip" data-avail-preset="coupure">Coupure type (Mar–Sam)</button>
        <button type="button" class="chip" data-avail-preset="clear">Tout vider</button>
      </div>
      <div class="availability">
        ${[1, 2, 3, 4, 5, 6, 0]
          .map(
            i => `
          <div class="availability-day" data-day="${i}">
            <strong>${days[i]}</strong>
            <div class="availability-rows">${(availability[i] || [])
              .map(p => availabilityRow(i, p))
              .join('')}</div>
            <button type="button" class="text-button add-availability" data-day="${i}">＋ Plage</button>
          </div>`
          )
          .join('')}
      </div>
      <label class="checkline"><input type="checkbox" name="active" ${
        e.active !== false ? 'checked' : ''
      }> Employé actif dans les plannings</label>
      <div class="form-actions">
        ${
          e.id && !state.shifts.some(s => s.employeeId === e.id)
            ? '<button type="button" class="danger" id="delete-employee">Supprimer</button>'
            : ''
        }
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );

  const form = $('#employee-form');
  const typeSelect = form.elements.contractType;
  typeSelect.onchange = () => {
    if (typeSelect.value === 'extra') form.elements.contractHours.value = '0';
    if (!e.id && typeSelect.value === 'apprentice' && form.elements.ageGroup.value !== 'adult') {
      form.elements.maxDaily.value = '8';
      form.elements.maxWeekly.value = '35';
    } else if (!e.id && typeSelect.value !== 'apprentice' && form.elements.maxDaily.value === '8') {
      const checkedRoles = $$('input[name="roles"]:checked', form).map(c => c.value);
      form.elements.maxDaily.value = String(
        hcrDefaultMaxDailyHours({ contractType: typeSelect.value, roles: checkedRoles })
      );
      if (form.elements.maxWeekly.value === '35') form.elements.maxWeekly.value = '48';
    }
  };

  const readDaySlots = dayIdx => {
    const container = $(`.availability-day[data-day="${dayIdx}"]`, form);
    const starts = $$('input[name="start' + dayIdx + '"]', container).map(el => el.value);
    const ends = $$('input[name="end' + dayIdx + '"]', container).map(el => el.value);
    return starts.map((s, idx) => ({ start: s, end: ends[idx] }));
  };
  const writeDaySlots = (dayIdx, slots) => {
    const rows = $(`.availability-day[data-day="${dayIdx}"] .availability-rows`, form);
    rows.innerHTML = slots.map(p => availabilityRow(dayIdx, p)).join('');
  };

  form.addEventListener('click', ev => {
    const wsBtn = ev.target.closest('[data-emp-ws]')?.dataset.empWs;
    if (wsBtn) {
      const box = $('#emp-workslots', form);
      if (wsBtn === 'global') {
        box.innerHTML = globalWorkSlots()
          .map(sl => workSlotRowHtml(sl))
          .join('');
      } else if (wsBtn === 'midi') {
        box.insertAdjacentHTML(
          'beforeend',
          workSlotRowHtml({
            label: 'Midi',
            start: '11:30',
            end: '15:00',
            pause: Number(state.settings.lunchBreakMinutes ?? 30),
          })
        );
      } else if (wsBtn === 'soir') {
        box.insertAdjacentHTML(
          'beforeend',
          workSlotRowHtml({
            label: 'Soir',
            start: '18:30',
            end: '23:00',
            pause: Number(state.settings.dinnerBreakMinutes ?? 0),
          })
        );
      } else if (wsBtn === 'clear') {
        box.innerHTML = '';
      }
      return;
    }
    const rmWs = ev.target.closest('.remove-workslot');
    if (rmWs) {
      rmWs.closest('.workslot-row').remove();
      return;
    }
    const preset = ev.target.closest('[data-avail-preset]')?.dataset.availPreset;
    if (preset) {
      if (preset === 'copy-mon-fri') {
        const mon = readDaySlots(1);
        [2, 3, 4, 5].forEach(d => writeDaySlots(d, mon));
      } else if (preset === 'copy-all') {
        const mon = readDaySlots(1);
        [2, 3, 4, 5, 6, 0].forEach(d => writeDaySlots(d, mon));
      } else if (preset === 'coupure') {
        [1, 0].forEach(d => writeDaySlots(d, []));
        [2, 3, 4, 5, 6].forEach(d =>
          writeDaySlots(d, [
            { start: '11:00', end: '15:00' },
            { start: '18:30', end: '23:30' },
          ])
        );
      } else if (preset === 'clear') {
        [1, 2, 3, 4, 5, 6, 0].forEach(d => writeDaySlots(d, []));
      }
      return;
    }
    const add = ev.target.closest('.add-availability');
    if (add) {
      const rows = add.closest('.availability-day').querySelector('.availability-rows');
      rows.insertAdjacentHTML('beforeend', availabilityRow(Number(add.dataset.day)));
      return;
    }
    const remove = ev.target.closest('.remove-availability');
    if (remove) remove.closest('.availability-row').remove();
  });

  if ($('#delete-employee', form)) {
    $('#delete-employee', form).onclick = async () => {
      if (
        await askConfirm(
          'Supprimer cet employé',
          `Supprimer définitivement ${e.name} ?`,
          'Supprimer',
          true
        )
      ) {
        state.employees = state.employees.filter(x => x.id !== e.id);
        state.absences = state.absences.filter(a => a.employeeId !== e.id);
        dialog.close();
        await save();
        toast('Employé supprimé.');
      }
    };
  }

  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const nextAvail = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => {
        const starts = f.getAll('start' + i);
        const ends = f.getAll('end' + i);
        return [i, starts.map((start, j) => ({ start, end: ends[j] }))];
      })
    );
    if (
      Object.values(nextAvail)
        .flat()
        .some(p => p.start === p.end)
    ) {
      return toast('Les heures de début et de fin doivent être différentes.', 'error');
    }
    const wsRows = $$('#emp-workslots .workslot-row', form);
    const workSlots = wsRows.map(row => ({
      id: id(),
      label: $('input[name="wsLabel"]', row).value.trim() || 'Service',
      start: $('input[name="wsStart"]', row).value,
      end: $('input[name="wsEnd"]', row).value,
      pause: Number($('input[name="wsPause"]', row).value || 0),
    }));
    if (workSlots.some(sl => sl.start === sl.end)) {
      return toast('Les horaires d’une plage travaillée doivent être différents.', 'error');
    }
    const v = {
      ...e,
      id: e.id || id(),
      name: f.get('name').trim(),
      contractType: f.get('contractType') || 'fulltime',
      ageGroup: f.get('ageGroup') || 'unknown',
      contractHours: Number(f.get('contractHours')),
      maxDaily: Number(f.get('maxDaily')),
      maxWeekly: Number(f.get('maxWeekly')),
      hourlyRate: f.get('hourlyRate') === '' || f.get('hourlyRate') === null ? null : Number(f.get('hourlyRate')),
      cpStartDate: f.get('cpStartDate') || null,
      trialEndDate: f.get('trialEndDate') || null,
      contractEndDate: f.get('contractEndDate') || null,
      medicalVisitDate: f.get('medicalVisitDate') || null,
      trainingLabel: String(f.get('trainingLabel') || '').trim(),
      trainingDate: f.get('trainingDate') || null,
      cpStartBalance: f.get('cpStartBalance') === '' || f.get('cpStartBalance') === null ? null : Number(f.get('cpStartBalance')),
      active: f.has('active'),
      roles: f.getAll('roles'),
      workSlots,
      availability: nextAvail,
    };
    if (!v.name || !v.roles.length) {
      return toast('Indiquez un nom et au moins un poste maîtrisé.', 'error');
    }
    if (v.hourlyRate !== null && (!Number.isFinite(v.hourlyRate) || v.hourlyRate < 0)) {
      return toast('Le taux horaire doit être un montant positif.', 'error');
    }
    state.employees = e.id
      ? state.employees.map(x => (x.id === e.id ? v : x))
      : [...state.employees, v];
    dialog.close();
    await save();
    toast(e.id ? 'Fiche employé mise à jour.' : 'Employé ajouté.');
  };
}

// Service du même salarié, au même horaire et au même poste, sur une autre date
function findSameShift(ref, date, shifts = state.shifts) {
  return shifts.find(
    x =>
      x.id !== ref.id &&
      x.date === date &&
      x.employeeId === ref.employeeId &&
      x.start === ref.start &&
      x.end === ref.end &&
      x.role === ref.role
  );
}

function shiftForm(s = {}, afterSave = null) {
  if (!state.employees.some(e => e.active)) {
    return toast('Ajoutez d’abord un employé actif dans l’onglet Équipe.', 'warn');
  }
  const isEdit = Boolean(s.id);
  const defaultRole =
    s.role ||
    eById(s.employeeId)?.roles?.[0] ||
    (roleFilter !== 'all' ? roleFilter : state.roles[0]);
  const defaultEmpId =
    s.employeeId ||
    state.employees.find(e => e.active && e.roles.includes(defaultRole))?.id ||
    state.employees.find(e => e.active)?.id;
  const targetDate = s.date || week;
  const initSlots = effectiveWorkSlotsFor(eById(defaultEmpId));
  const initStart = s.start || initSlots[0]?.start || '11:30';
  const initEnd = s.end || initSlots[0]?.end || '15:00';
  const existingEmpDay = state.shifts.filter(
    x => x.employeeId === defaultEmpId && x.date === targetDate && x.id !== s.id
  );
  const initPause =
    s.pause !== undefined
      ? s.pause
      : defaultShiftBreak(initStart, initEnd, state.settings, existingEmpDay);

  open(
    isEdit ? 'Modifier le service' : 'Ajouter un service',
    `<form id="shift-form">
      <div class="segmented st-617963">
        <button type="button" class="active" data-shift-tab="plan">1. Planification</button>
        <button type="button" data-shift-tab="actual">2. Heures réalisées ${
          s.actualStart ? '✓' : ''
        }</button>
      </div>

      <div class="tab-panel" data-panel="plan">
        <div id="dynamic-slot-chips" class="preset-bar"></div>
        <div class="form-grid">
          ${select(
            'Employé',
            'employeeId',
            state.employees
              .filter(e => e.active || e.id === s.employeeId)
              .map(e => opt(e.id, e.name, e.id === defaultEmpId))
              .join('')
          )}
          ${input('Date', 'date', targetDate, 'date', 'required')}
          ${select(
            'Poste',
            'role',
            state.roles.map(r => opt(r, r, r === defaultRole)).join('')
          )}
          ${input(
            'Pause libre non travaillée (minutes)',
            'pause',
            initPause,
            'number',
            'min="0" max="1439" required'
          )}
          ${input('Début prévu', 'start', initStart, 'time', 'required')}
          ${input('Fin prévue', 'end', initEnd, 'time', 'required')}
        </div>
        <p class="footnote st-9e3c4c">Pause sans heure fixe : ${
          state.settings.lunchBreakMinutes ?? 30
        } min appliquées automatiquement sur le service du midi, ${
      state.settings.dinnerBreakMinutes ?? 0
    } min le soir.</p>
        <details class="advanced-pause" ${s.pauseStart ? 'open' : ''}>
          <summary>Option avancée : fixer une heure précise de pause (facultatif)</summary>
          <div class="st-128ab1">
            ${input('Début fixe de la pause', 'pauseStart', s.pauseStart || '', 'time')}
          </div>
        </details>
        ${
          !isEdit
            ? `<div class="st-002535">
                <label>Dupliquer aussi ce service sur d’autres jours de la semaine</label>
                <div class="checks st-0f9ed7">
                  ${Array.from({ length: 7 }, (_, idx) => {
                    const d = addDays(week, idx);
                    return `<label><input type="checkbox" name="extraDates" value="${d}" ${
                      d === targetDate ? 'checked disabled' : ''
                    }> ${short[day(d)]}</label>`;
                  }).join('')}
                </div>
              </div>`
            : `<div class="st-002535 apply-days">
                <label>Appliquer aussi cette modification aux autres jours de la semaine</label>
                <div class="checks st-0f9ed7">
                  ${Array.from({ length: 7 }, (_, idx) => {
                    const d = addDays(week, idx);
                    if (d === s.date) return `<label><input type="checkbox" checked disabled> ${short[day(d)]}</label>`;
                    const twin = findSameShift(s, d);
                    return `<label${twin ? ' class="is-twin" title="Même horaire déjà planifié ce jour-là"' : ''}><input type="checkbox" name="applyDates" value="${d}" ${
                      twin ? 'checked' : ''
                    }> ${short[day(d)]}${twin ? ' ✓' : ''}</label>`;
                  }).join('')}
                </div>
                <p class="footnote">✓ : même horaire déjà planifié ce jour-là, il sera remplacé par la modification. Un jour coché sans ✓ reçoit un nouveau service.</p>
              </div>`
        }
        <input type="hidden" name="addCoupureEvening" value="0">
        <input type="hidden" name="eveningStart" value="18:30">
        <input type="hidden" name="eveningEnd" value="23:00">
        <input type="hidden" name="eveningPause" value="0">
        <div id="coupure-banner" class="notice st-52fb24">
          <span id="coupure-banner-text">Mode Journée complète activé : Midi + Soir seront créés ensemble.</span>
          <button type="button" id="cancel-coupure">×</button>
        </div>
      </div>

      <div class="tab-panel" data-panel="actual" hidden>
        <div class="preset-bar">
          <span>Pointage :</span>
          <button type="button" class="chip" id="copy-planned-to-actual">Copier les horaires prévus</button>
          <button type="button" class="chip" id="clear-actual">Effacer le réalisé</button>
        </div>
        <div class="form-grid">
          ${input('Début réalisé', 'actualStart', s.actualStart || '', 'time')}
          ${input('Fin réalisée', 'actualEnd', s.actualEnd || '', 'time')}
          ${input(
            'Pause réalisée (minutes)',
            'actualPause',
            s.actualPause ?? initPause,
            'number',
            'min="0" max="1439"'
          )}
          ${input(
            'Motif d’écart / commentaire',
            'actualReason',
            s.actualReason || '',
            'text',
            'maxlength="200"'
          )}
        </div>
        <label class="checkline st-553a64"><input type="checkbox" name="actualVerified" ${
          s.actualVerified ? 'checked' : ''
        }> Heures réalisées contrôlées et validées</label>
      </div>

      <div id="shift-live-summary" class="shift-summary-box"></div>
      <div id="shift-live-warnings" class="live-warnings" hidden></div>

      <div class="form-actions">
        ${
          isEdit
            ? '<button type="button" class="danger" id="delete-shift">Supprimer</button><button type="button" class="secondary" id="dup-emp-day-btn">⧉ Dupliquer sur la semaine</button><button type="button" class="secondary" id="replacement">Remplaçants</button>'
            : ''
        }
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );

  const form = $('#shift-form');
  let pauseManuallyTouched = isEdit;

  function syncAutoPause() {
    if (pauseManuallyTouched) return;
    const empDay = state.shifts.filter(
      x =>
        x.employeeId === form.elements.employeeId.value &&
        x.date === form.elements.date.value &&
        x.id !== s.id
    );
    form.elements.pause.value = String(
      defaultShiftBreak(
        form.elements.start.value,
        form.elements.end.value,
        state.settings,
        empDay
      )
    );
  }

  function renderPresetChips() {
    const emp = eById(form.elements.employeeId.value);
    const empHasCustom = Boolean(emp?.workSlots?.length);
    const slots = effectiveWorkSlotsFor(emp);
    const midiSlot = slots.find(x => isLunchShift(x.start, x.end)) || slots[0];
    const soirSlot = slots.find(x => !isLunchShift(x.start, x.end)) || slots[1];
    $('#dynamic-slot-chips', form).innerHTML = `
      <span>${empHasCustom ? `Plages de ${esc(emp.name)} :` : 'Plages types :'}</span>
      ${slots
        .map(
          sl =>
            `<button type="button" class="chip" data-shift-preset="${esc(sl.start)}|${esc(
              sl.end
            )}|${Number(sl.pause ?? 0)}|">${esc(sl.label)} (${esc(sl.start)}–${esc(sl.end)}${
              sl.pause ? ` · ${sl.pause}m` : ''
            })</button>`
        )
        .join('')}
      ${
        !isEdit && midiSlot && soirSlot && midiSlot !== soirSlot
          ? `<button type="button" class="chip" data-shift-coupure="${esc(midiSlot.start)}|${esc(
              midiSlot.end
            )}|${Number(midiSlot.pause ?? 30)}|${esc(soirSlot.start)}|${esc(
              soirSlot.end
            )}|${Number(soirSlot.pause ?? 0)}">Midi + Soir complet</button>`
          : ''
      }`;
  }

  renderPresetChips();

  // Gestion des onglets de la modale
  $$('[data-shift-tab]', form).forEach(btn => {
    btn.onclick = () => {
      $$('[data-shift-tab]', form).forEach(x => x.classList.toggle('active', x === btn));
      $$('.tab-panel', form).forEach(p => {
        p.hidden = p.dataset.panel !== btn.dataset.shiftTab;
      });
    };
  });

  form.addEventListener('click', ev => {
    const presetBtn = ev.target.closest('[data-shift-preset]');
    if (presetBtn) {
      const [st, en, pa, ps] = presetBtn.dataset.shiftPreset.split('|');
      form.elements.start.value = st;
      form.elements.end.value = en;
      form.elements.pause.value = pa;
      form.elements.pauseStart.value = ps || '';
      pauseManuallyTouched = true;
      if (form.elements.addCoupureEvening) {
        form.elements.addCoupureEvening.value = '0';
        const banner = $('#coupure-banner', form);
        if (banner) banner.style.display = 'none';
      }
      refreshLivePreview();
      return;
    }
    const coupureBtn = ev.target.closest('[data-shift-coupure]');
    if (coupureBtn) {
      const [mSt, mEn, mPa, sSt, sEn, sPa] = coupureBtn.dataset.shiftCoupure.split('|');
      form.elements.start.value = mSt;
      form.elements.end.value = mEn;
      form.elements.pause.value = mPa;
      form.elements.pauseStart.value = '';
      form.elements.addCoupureEvening.value = '1';
      form.elements.eveningStart.value = sSt;
      form.elements.eveningEnd.value = sEn;
      form.elements.eveningPause.value = sPa;
      pauseManuallyTouched = true;
      $('#coupure-banner-text', form).textContent =
        `Journée complète activée : ${mSt}–${mEn} (pause ${mPa}m) + ${sSt}–${sEn}${
          Number(sPa) ? ` (pause ${sPa}m)` : ' (sans pause)'
        }.`;
      $('#coupure-banner', form).style.display = 'flex';
      refreshLivePreview();
    }
  });

  if ($('#cancel-coupure', form)) {
    $('#cancel-coupure', form).onclick = () => {
      form.elements.addCoupureEvening.value = '0';
      $('#coupure-banner', form).style.display = 'none';
      refreshLivePreview();
    };
  }

  $('#copy-planned-to-actual', form).onclick = () => {
    form.elements.actualStart.value = form.elements.start.value;
    form.elements.actualEnd.value = form.elements.end.value;
    form.elements.actualPause.value = form.elements.pause.value;
    form.elements.actualVerified.checked = false;
    refreshLivePreview();
  };
  $('#clear-actual', form).onclick = () => {
    form.elements.actualStart.value = '';
    form.elements.actualEnd.value = '';
    form.elements.actualPause.value = '0';
    form.elements.actualVerified.checked = false;
    refreshLivePreview();
  };

  function buildCandidateShift(dateOverride = null) {
    return {
      id: s.id || 'preview',
      employeeId: form.elements.employeeId.value,
      date: dateOverride || form.elements.date.value,
      role: form.elements.role.value,
      start: form.elements.start.value,
      end: form.elements.end.value,
      pause: Number(form.elements.pause.value || 0),
      pauseStart: form.elements.pauseStart.value,
      actualStart: form.elements.actualStart.value,
      actualEnd: form.elements.actualEnd.value,
      actualPause: Number(form.elements.actualPause.value || 0),
      actualReason: form.elements.actualReason.value.trim(),
      actualVerified: form.elements.actualVerified.checked,
    };
  }

  function refreshLivePreview() {
    const cand = buildCandidateShift();
    const net = duration(cand.start, cand.end, cand.pause);
    const meals = mealCount(cand);
    const emp = eById(cand.employeeId);
    $('#shift-live-summary', form).innerHTML = `
      <span>Durée nette : <strong>${hours(net)}</strong>${
      cand.pause ? ` (pause libre ${cand.pause} min déduite)` : ''
    }</span>
      ${minutes(cand.end) < minutes(cand.start) ? '<span>Fin le lendemain</span>' : ''}
      <span>Repas HCR estimé : <strong>${meals}</strong></span>`;
    const errs = checkShift(cand, emp, state.shifts, state.absences, state.settings).filter(m =>
      LEGAL_TIME_MESSAGES.has(m)
    );
    const warnBox = $('#shift-live-warnings', form);
    if (errs.length) {
      warnBox.hidden = false;
      warnBox.innerHTML = `<strong>⚠ Horaires à vérifier :</strong> ${errs
        .map(esc)
        .join(' · ')}`;
    } else {
      warnBox.hidden = true;
    }
  }

  form.addEventListener('input', ev => {
    if (ev.target?.name === 'pause') pauseManuallyTouched = true;
    refreshLivePreview();
  });
  form.addEventListener('change', ev => {
    const fieldName = ev.target?.name;
    if (fieldName === 'employeeId') renderPresetChips();
    if (['employeeId', 'start', 'end', 'date'].includes(fieldName)) syncAutoPause();
    refreshLivePreview();
  });
  refreshLivePreview();

  if (isEdit) {
    $('#dup-emp-day-btn', form).onclick = () => {
      dialog.close();
      duplicateEmployeeDayModal(s.employeeId, s.date);
    };
    $('#replacement', form).onclick = () => {
      const candidates = state.employees
        .filter(e => e.active && e.id !== s.employeeId)
        .map(e => ({
          e,
          issues: checkShift(
            { ...s, employeeId: e.id },
            e,
            state.shifts,
            state.absences,
            state.settings
          ),
        }))
        .filter(x => !x.issues.some(isHardIssue));
      open(
        'Remplaçants disponibles',
        candidates.length
          ? candidates
              .map(
                ({ e, issues: iss }) => `
            <div class="setting-line">
              <span><strong>${name(e)}</strong><small>${
                  iss.length ? esc(iss.join(' · ')) : '✓ Aucune alerte détectée'
                }</small></span>
              <button type="button" class="secondary small" data-replace="${e.id}">Affecter</button>
            </div>`
              )
              .join('')
          : '<p>Aucun remplaçant disponible sans conflit bloquant sur ce créneau.</p>'
      );
      $$('[data-replace]', modal).forEach(b => {
        b.onclick = async () => {
          const employeeId = b.dataset.replace;
          state.shifts = state.shifts.map(x => (x.id === s.id ? { ...x, employeeId } : x));
          dialog.close();
          await save();
          toast('Service réaffecté.');
        };
      });
    };

    $('#delete-shift', form).onclick = async () => {
      state.shifts = state.shifts.filter(x => x.id !== s.id);
      dialog.close();
      await save();
      toast('Service supprimé (annulable via Cmd/Ctrl+Z).');
    };
  }

  form.onsubmit = async ev => {
    ev.preventDefault();
    const v = buildCandidateShift();
    v.id = s.id || id();

    if (v.pauseStart) {
      let ps = minutes(v.pauseStart);
      const st = minutes(v.start);
      if (ps < st) ps += 1440;
      if (!v.pause || ps < st || ps + v.pause > st + duration(v.start, v.end, 0)) {
        return toast('La pause prévue doit être comprise à l’intérieur du service.', 'error');
      }
    }
    if (v.start === v.end || v.pause >= duration(v.start, v.end, 0)) {
      return toast('Vérifiez les horaires prévus et la durée de pause.', 'error');
    }
    if (v.actualVerified && !v.actualStart) {
      return toast('Saisissez les heures réalisées avant de cocher la validation.', 'error');
    }
    if (
      Boolean(v.actualStart) !== Boolean(v.actualEnd) ||
      (v.actualStart &&
        (v.actualStart === v.actualEnd || v.actualPause >= duration(v.actualStart, v.actualEnd, 0)))
    ) {
      return toast('Vérifiez les heures réalisées et la pause réelle.', 'error');
    }

    const datesToCreate = isEdit
      ? [v.date]
      : [
          ...new Set([
            v.date,
            ...$$('input[name="extraDates"]:checked:not(:disabled)', form).map(c => c.value),
          ]),
        ];

    const newItems = [];
    for (const dt of datesToCreate) {
      newItems.push({ ...v, id: dt === v.date && isEdit ? v.id : id(), date: dt });
      if (!isEdit && form.elements.addCoupureEvening?.value === '1') {
        newItems.push({
          ...v,
          id: id(),
          date: dt,
          start: form.elements.eveningStart?.value || '18:30',
          end: form.elements.eveningEnd?.value || '23:00',
          pause: Number(form.elements.eveningPause?.value || 0),
          pauseStart: '',
        });
      }
    }

    let simulatedShifts = isEdit
      ? state.shifts.map(x => (x.id === s.id ? newItems[0] : x))
      : [...state.shifts, ...newItems];
    let propagated = 0;
    if (isEdit) {
      const applyDates = $$('input[name="applyDates"]:checked', form)
        .map(c => c.value)
        .filter(d => d !== v.date);
      const { id: _id, date: _date, actualStart, actualEnd, actualPause, actualReason, actualVerified, ...planned } = v;
      for (const d of applyDates) {
        const twin = findSameShift(s, d, simulatedShifts);
        if (twin) simulatedShifts = simulatedShifts.map(x => (x.id === twin.id ? { ...x, ...planned } : x));
        else simulatedShifts.push({ ...planned, id: id(), date: d });
        propagated++;
      }
    }

    state.shifts = simulatedShifts;
    dialog.close();
    if (await save()) {
      toast(isEdit ? (propagated ? `Service mis à jour sur ${propagated + 1} jours.` : 'Service mis à jour.') : `${newItems.length} service(s) enregistré(s).`);
      if (afterSave) afterSave();
    }
  };
}

function workSlotsForm() {
  open(
    'Plages horaires travaillées & Pauses (global)',
    `<form id="work-slots-form">
      <p class="footnote st-3c9b16">Définissez les plages de travail habituelles de votre établissement et la règle de pause par service. Les pauses sont à horaire libre (non fixe) : par défaut <strong>30 min le midi uniquement</strong>.</p>
      <div class="form-grid st-8e8697">
        ${input(
          'Pause par défaut — Service du Midi (min)',
          'lunchBreakMinutes',
          state.settings.lunchBreakMinutes ?? 30,
          'number',
          'min="0" max="180" required'
        )}
        ${input(
          'Pause par défaut — Service du Soir (min)',
          'dinnerBreakMinutes',
          state.settings.dinnerBreakMinutes ?? 0,
          'number',
          'min="0" max="180" required'
        )}
      </div>
      <label>Plages horaires travaillées types (Intitulé · Début · Fin · Pause en min)</label>
      <div id="global-workslots" class="workslot-editor">
        ${globalWorkSlots()
          .map(sl => workSlotRowHtml(sl))
          .join('')}
      </div>
      <div class="availability-toolbar">
        <button type="button" class="chip" id="add-global-midi">＋ Plage Midi (30m pause)</button>
        <button type="button" class="chip" id="add-global-soir">＋ Plage Soir (0m pause)</button>
        <button type="button" class="chip" id="add-global-continu">＋ Journée continue (30m pause)</button>
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );

  const form = $('#work-slots-form');
  const box = $('#global-workslots', form);
  $('#add-global-midi', form).onclick = () =>
    box.insertAdjacentHTML(
      'beforeend',
      workSlotRowHtml({
        label: 'Service Midi',
        start: '11:30',
        end: '15:00',
        pause: Number(form.elements.lunchBreakMinutes.value || 30),
      })
    );
  $('#add-global-soir', form).onclick = () =>
    box.insertAdjacentHTML(
      'beforeend',
      workSlotRowHtml({
        label: 'Service Soir',
        start: '18:30',
        end: '23:00',
        pause: Number(form.elements.dinnerBreakMinutes.value || 0),
      })
    );
  $('#add-global-continu', form).onclick = () =>
    box.insertAdjacentHTML(
      'beforeend',
      workSlotRowHtml({
        label: 'Continu',
        start: '10:00',
        end: '18:30',
        pause: Number(form.elements.lunchBreakMinutes.value || 30),
      })
    );

  form.addEventListener('click', ev => {
    const rm = ev.target.closest('.remove-workslot');
    if (rm) rm.closest('.workslot-row').remove();
  });

  form.onsubmit = async ev => {
    ev.preventDefault();
    const rows = $$('.workslot-row', box);
    if (!rows.length) return toast('Conservez au moins une plage horaire globale.', 'error');
    const slots = rows.map(row => ({
      id: id(),
      label: $('input[name="wsLabel"]', row).value.trim() || 'Service',
      start: $('input[name="wsStart"]', row).value,
      end: $('input[name="wsEnd"]', row).value,
      pause: Number($('input[name="wsPause"]', row).value || 0),
    }));
    if (slots.some(sl => sl.start === sl.end)) {
      return toast('Les heures de début et de fin doivent être différentes.', 'error');
    }
    state.settings.lunchBreakMinutes = Number(form.elements.lunchBreakMinutes.value || 0);
    state.settings.dinnerBreakMinutes = Number(form.elements.dinnerBreakMinutes.value || 0);
    state.settings.workSlots = slots;
    dialog.close();
    await save();
    toast('Plages horaires globales et pauses enregistrées.');
  };
}

function applyEmployeeWorkSlotsModal(emp) {
  if (!emp) return;
  const slots = effectiveWorkSlotsFor(emp);
  const isCustom = Boolean(emp.workSlots?.length);
  const defaultRole = emp.roles?.[0] || state.roles[0];

  open(
    `Appliquer les plages types de ${esc(emp.name)}`,
    `<form id="apply-slots-form">
      <p class="footnote st-d8f2f7">Source : <strong>${
        isCustom
          ? 'Plages individuelles du salarié'
          : 'Plages globales de l’établissement'
      }</strong>. Cochez les plages et les jours de la semaine à remplir.</p>

      <label>Plages à planifier</label>
      <div class="checks st-d0fa8b">
        ${slots
          .map(
            (sl, idx) =>
              `<label><input type="checkbox" name="slotIdx" value="${idx}" checked> <strong>${esc(
                sl.label
              )}</strong> (${esc(sl.start)}–${esc(sl.end)}${
                sl.pause ? `, pause libre ${sl.pause}m` : ''
              })</label>`
          )
          .join('')}
      </div>

      ${select(
        'Poste à affecter',
        'role',
        (emp.roles?.length ? emp.roles : state.roles)
          .map(r => opt(r, r, r === defaultRole))
          .join('')
      )}

      <label class="st-002535">Jours de la semaine (${fmt(week)} – ${fmt(
      addDays(week, 6)
    )})</label>
      <div class="availability-toolbar">
        <button type="button" class="chip" data-pick-days="avail">Jours disponibles</button>
        <button type="button" class="chip" data-pick-days="mon-fri">Lun–Ven</button>
        <button type="button" class="chip" data-pick-days="tue-sat">Mar–Sam</button>
        <button type="button" class="chip" data-pick-days="all">Tous</button>
      </div>
      <div class="checks st-d0fa8b">
        ${Array.from({ length: 7 }, (_, i) => {
          const d = addDays(week, i);
          const avail = isDayAvailable(emp, d, state.absences, state.settings).available;
          return `<label><input type="checkbox" name="targetDates" value="${d}" ${
            avail ? 'checked' : ''
          }> ${days[day(d)]} ${fmt(d)}</label>`;
        }).join('')}
      </div>

      <label class="checkline"><input type="checkbox" name="replaceExisting" checked> Remplacer les services déjà présents de ${esc(
        emp.name
      )} sur les jours cochés</label>

      <div class="form-actions">
        <button type="button" class="secondary" id="edit-emp-slots-shortcut">Modifier ses plages individuelles</button>
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Appliquer sur la semaine</button>
      </div>
    </form>`
  );

  const form = $('#apply-slots-form');
  $('#edit-emp-slots-shortcut', form).onclick = () => {
    dialog.close();
    employeeForm(emp);
  };
  form.addEventListener('click', ev => {
    const mode = ev.target.closest('[data-pick-days]')?.dataset.pickDays;
    if (!mode) return;
    $$('input[name="targetDates"]', form).forEach(cb => {
      const wd = day(cb.value);
      if (mode === 'avail') {
        cb.checked = isDayAvailable(emp, cb.value, state.absences, state.settings).available;
      } else if (mode === 'mon-fri') {
        cb.checked = wd >= 1 && wd <= 5;
      } else if (mode === 'tue-sat') {
        cb.checked = wd >= 2 && wd <= 6;
      } else if (mode === 'all') {
        cb.checked = true;
      }
    });
  });

  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const chosenIdxs = f.getAll('slotIdx').map(Number);
    const chosenDates = f.getAll('targetDates');
    const role = f.get('role');
    const replace = f.has('replaceExisting');

    if (!chosenIdxs.length || !chosenDates.length) {
      return toast('Sélectionnez au moins une plage et un jour.', 'warn');
    }

    let baseShifts = state.shifts;
    if (replace) {
      const targetSet = new Set(chosenDates);
      baseShifts = baseShifts.filter(
        s => !(s.employeeId === emp.id && targetSet.has(s.date))
      );
    }

    const created = [];
    for (const d of chosenDates) {
      let lunchBreakUsedToday = baseShifts.some(
        x => x.employeeId === emp.id && x.date === d && isLunchShift(x.start, x.end) && x.pause > 0
      );
      for (const idx of chosenIdxs) {
        const sl = slots[idx];
        let pause = Number(sl.pause ?? 0);
        if (isLunchShift(sl.start, sl.end)) {
          if (lunchBreakUsedToday) pause = 0;
          else if (pause > 0) lunchBreakUsedToday = true;
        }
        created.push({
          id: id(),
          employeeId: emp.id,
          date: d,
          role,
          start: sl.start,
          end: sl.end,
          pause,
          pauseStart: '',
        });
      }
    }

    state.shifts = [...baseShifts, ...created];
    dialog.close();
    await save();
    toast(`${created.length} service(s) planifié(s) pour ${emp.name}.`);
  };
}

function duplicateEmployeeDayModal(empId, sourceDate) {
  const emp = eById(empId);
  const sourceShifts = state.shifts
    .filter(s => s.employeeId === empId && s.date === sourceDate)
    .sort((a, b) => a.start.localeCompare(b.start));
  if (!emp || !sourceShifts.length) {
    return toast('Aucun service à dupliquer pour cet employé sur ce jour.', 'warn');
  }

  open(
    `Dupliquer les horaires de ${esc(emp.name)}`,
    `<form id="dup-emp-day-form">
      <p class="footnote st-48005b">Journée modèle : <strong>${
        days[day(sourceDate)]
      } ${fmt(sourceDate)}</strong></p>
      <div class="shift-summary-box st-3c9b16">
        ${sourceShifts
          .map(
            s =>
              `<span><strong>${esc(s.start)}–${esc(s.end)}</strong> · ${esc(s.role)}${
                s.pause ? ` (pause ${s.pause}m)` : ''
              }</span>`
          )
          .join(' · ')}
      </div>

      <label>Dupliquer sur les autres jours de la semaine</label>
      <div class="availability-toolbar">
        <button type="button" class="chip" data-dup-pick="avail">Jours disponibles</button>
        <button type="button" class="chip" data-dup-pick="mon-fri">Lun–Ven</button>
        <button type="button" class="chip" data-dup-pick="tue-sat">Mar–Sam</button>
        <button type="button" class="chip" data-dup-pick="all">Tous les autres jours</button>
      </div>
      <div class="checks st-d0fa8b">
        ${Array.from({ length: 7 }, (_, i) => {
          const d = addDays(week, i);
          if (d === sourceDate) return '';
          const avail = isDayAvailable(emp, d, state.absences, state.settings).available;
          return `<label><input type="checkbox" name="targetDates" value="${d}" ${
            avail ? 'checked' : ''
          }> ${days[day(d)]} ${fmt(d)}</label>`;
        }).join('')}
      </div>

      <label class="checkline"><input type="checkbox" name="replaceExisting" checked> Remplacer les services existants de ${esc(
        emp.name
      )} sur les jours cochés</label>

      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Dupliquer ces horaires</button>
      </div>
    </form>`
  );

  const form = $('#dup-emp-day-form');
  form.addEventListener('click', ev => {
    const mode = ev.target.closest('[data-dup-pick]')?.dataset.dupPick;
    if (!mode) return;
    $$('input[name="targetDates"]', form).forEach(cb => {
      const wd = day(cb.value);
      if (mode === 'avail') {
        cb.checked = isDayAvailable(emp, cb.value, state.absences, state.settings).available;
      } else if (mode === 'mon-fri') {
        cb.checked = wd >= 1 && wd <= 5;
      } else if (mode === 'tue-sat') {
        cb.checked = wd >= 2 && wd <= 6;
      } else if (mode === 'all') {
        cb.checked = true;
      }
    });
  });

  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const targets = f.getAll('targetDates');
    if (!targets.length) return toast('Cochez au moins un jour de destination.', 'warn');
    const replace = f.has('replaceExisting');

    let nextShifts = state.shifts;
    if (replace) {
      const tSet = new Set(targets);
      nextShifts = nextShifts.filter(s => !(s.employeeId === empId && tSet.has(s.date)));
    }

    const added = targets.flatMap(dt =>
      sourceShifts.map(s => ({
        id: id(),
        employeeId: empId,
        date: dt,
        role: s.role,
        start: s.start,
        end: s.end,
        pause: s.pause,
        pauseStart: s.pauseStart || '',
      }))
    );

    state.shifts = [...nextShifts, ...added];
    dialog.close();
    await save();
    toast(`${added.length} service(s) dupliqué(s) pour ${emp.name}.`);
  };
}

function copyDayModal(defaultSource = week) {
  open(
    'Dupliquer un jour entier (toute l’équipe)',
    `<form id="copy-day-form">
      <div class="form-grid">
        ${select(
          'Jour à copier (source)',
          'from',
          Array.from({ length: 7 }, (_, i) => {
            const d = addDays(week, i);
            const cnt = state.shifts.filter(s => s.date === d).length;
            return opt(
              d,
              `${days[day(d)]} ${fmt(d)} (${cnt} service${cnt > 1 ? 's' : ''})`,
              d === defaultSource
            );
          }).join('')
        )}
        ${input('Autre date cible libre (facultatif)', 'extraDate', '', 'date')}
      </div>

      <label class="st-553a64">Jours de destination dans la semaine affichée</label>
      <div class="availability-toolbar">
        <button type="button" class="chip" data-daycopy-pick="mon-fri">Lun–Ven</button>
        <button type="button" class="chip" data-daycopy-pick="tue-sat">Mar–Sam</button>
        <button type="button" class="chip" data-daycopy-pick="all">Toute la semaine</button>
        <button type="button" class="chip" data-daycopy-pick="none">Tout décocher</button>
      </div>
      <div class="checks st-d0fa8b" id="copy-day-targets"></div>

      <label class="checkline"><input type="checkbox" name="replaceExisting" checked> Remplacer les services déjà présents sur les jours cibles</label>

      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Dupliquer la journée</button>
      </div>
    </form>`
  );

  const form = $('#copy-day-form');
  const renderTargets = () => {
    const src = form.elements.from.value;
    $('#copy-day-targets', form).innerHTML = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(week, i);
      if (d === src) return '';
      return `<label><input type="checkbox" name="toDates" value="${d}" ${
        d === addDays(src, 1) ? 'checked' : ''
      }> ${days[day(d)]} ${fmt(d)}</label>`;
    }).join('');
  };
  renderTargets();
  form.elements.from.onchange = renderTargets;

  form.addEventListener('click', ev => {
    const mode = ev.target.closest('[data-daycopy-pick]')?.dataset.daycopyPick;
    if (!mode) return;
    $$('input[name="toDates"]', form).forEach(cb => {
      const wd = day(cb.value);
      if (mode === 'mon-fri') cb.checked = wd >= 1 && wd <= 5;
      else if (mode === 'tue-sat') cb.checked = wd >= 2 && wd <= 6;
      else if (mode === 'all') cb.checked = true;
      else if (mode === 'none') cb.checked = false;
    });
  });

  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const src = f.get('from');
    const source = state.shifts.filter(s => s.date === src);
    if (!source.length) return toast('Aucun service à dupliquer sur le jour source.', 'warn');

    const targets = [
      ...new Set(
        [...f.getAll('toDates'), f.get('extraDate')].filter(d => d && d !== src)
      ),
    ];
    if (!targets.length) return toast('Sélectionnez au moins un jour de destination.', 'warn');

    let nextShifts = state.shifts;
    if (f.has('replaceExisting')) {
      const tSet = new Set(targets);
      nextShifts = nextShifts.filter(s => !tSet.has(s.date));
    }

    const copied = targets.flatMap(dt =>
      source.map(s => ({
        id: id(),
        employeeId: s.employeeId,
        date: dt,
        role: s.role,
        start: s.start,
        end: s.end,
        pause: s.pause,
        pauseStart: s.pauseStart || '',
      }))
    );

    state.shifts = [...nextShifts, ...copied];
    dialog.close();
    await save();
    toast(
      `Journée dupliquée sur ${targets.length} jour(s) (${copied.length} service(s) créé(s)).`
    );
  };
}

function instanceTransferModal() {
  const curMonth = activeMonthStr();
  open(
    'Transférer / Exporter vers une autre instance',
    `<div class="segmented st-8e8697">
      <button type="button" class="active" data-transfer-tab="export">1. Exporter depuis cet appareil</button>
      <button type="button" data-transfer-tab="import">2. Importer d’une autre instance</button>
    </div>

    <div class="tab-panel" data-tpanel="export">
      <form id="transfer-export-form">
        <p class="footnote st-d8f2f7">Génère un fichier portable. Sans code, les données personnelles sont lisibles par toute personne ayant accès au fichier. Les exports CSV et PDF sont également lisibles.</p>
        <div class="form-grid">
          ${select(
            'Données à exporter',
            'scope',
            opt('all', 'Tout l’établissement (équipe, créneaux et tous les plannings)', true) +
              opt('week', `Semaine affichée (${fmt(week)} – ${fmt(addDays(week, 6))}) + équipe`) +
              opt('month', `Mois affiché (${monthShortLabel(curMonth)}) + équipe`) +
              opt('config', 'Configuration, équipe et créneaux seuls (sans planning)')
          )}
          ${input(
            'Code de protection (facultatif, min. 6 car.)',
            'transferPassword',
            '',
            'password',
            'placeholder="Vide = import direct sans code" autocomplete="new-password"'
          )}
        </div>
        <p class="footnote">Sans code, le fichier est lisible par tous : les taux horaires et le chiffre d’affaires n’y sont pas inclus.</p>
        <div class="preset-bar st-398720">
          <span>Autres formats rapides :</span>
          <button type="button" class="chip" id="quick-export-csv">Exporter CSV (Excel)</button>
          <button type="button" class="chip" id="quick-export-pdf">Exporter PDF</button>
        </div>
        <div class="form-actions">
          <button type="button" class="secondary" data-close>Fermer</button>
          <button class="primary">Télécharger le fichier inter-instances</button>
        </div>
      </form>
    </div>

    <div class="tab-panel" data-tpanel="import" hidden>
      <form id="transfer-import-form">
        <p class="footnote st-d8f2f7">Importez un fichier issu d’une autre instance RestoPlanning (<code>.resto-transfer.json</code> ou <code>.json</code>).</p>
        <div class="form-grid">
          ${select(
            'Mode d’importation',
            'mode',
            opt(
              'merge',
              'Fusionner avec cette instance (conserve les services existants)',
              true
            ) + opt('replace', 'Remplacer toutes les données de cette instance')
          )}
          ${input(
            'Code de protection (si le fichier a été protégé)',
            'transferPassword',
            '',
            'password',
            'placeholder="Laisser vide si non protégé" autocomplete="off"'
          )}
        </div>
        <label class="st-002535">Fichier à importer
          <input type="file" name="file" accept=".json,.resto,application/json" required>
        </label>
        <div class="form-actions">
          <button type="button" class="secondary" data-close>Annuler</button>
          <button class="primary">Importer maintenant</button>
        </div>
      </form>
    </div>`
  );

  $$('[data-transfer-tab]', modal).forEach(btn => {
    btn.onclick = () => {
      $$('[data-transfer-tab]', modal).forEach(x => x.classList.toggle('active', x === btn));
      $$('[data-tpanel]', modal).forEach(p => {
        p.hidden = p.dataset.tpanel !== btn.dataset.transferTab;
      });
    };
  });

  $('#quick-export-csv', modal).onclick = () => {
    dialog.close();
    csvWeek();
  };
  $('#quick-export-pdf', modal).onclick = async () => {
    dialog.close();
    await exportPdf(`planning-${week}.pdf`);
  };

  $('#transfer-export-form', modal).onsubmit = async ev => {
    ev.preventDefault();
    try {
      const f = new FormData(ev.target);
      const scope = f.get('scope');
      let from = '';
      let to = '';
      if (scope === 'week') {
        from = week;
        to = addDays(week, 7);
      } else if (scope === 'month') {
        [from, to] = monthBounds(curMonth);
      }
      const code = f.get('transferPassword');
      const built = buildInstanceExportState(state, { scope, from, to });
      // Sans code, le fichier est lisible par tous : ni taux horaires ni chiffre d'affaires.
      const subset = code ? built : stripFinancialData(built);
      const envelope = await packTransferPayload(subset, code);
      const stamp = new Date().toISOString().slice(0, 10);
      download(
        `restoplanning-transfert-${scope}-${stamp}.resto-transfer.json`,
        JSON.stringify(envelope, null, 2),
        'application/json'
      );
      dialog.close();
      toast('Fichier de transfert inter-instances prêt.');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  $('#transfer-import-form', modal).onsubmit = async ev => {
    ev.preventDefault();
    try {
      const f = new FormData(ev.target);
      const file = f.get('file');
      if (!file || !file.size) return toast('Sélectionnez un fichier à importer.', 'warn');
      const rawJson = JSON.parse(await file.text());
      const incoming = await unpackTransferPayload(rawJson, f.get('transferPassword'));
      const mode = f.get('mode');
      const summary = `Le fichier contient ${incoming.employees.length} salarié(s), ${incoming.shifts.length} service(s) et ${incoming.absences.length} absence(s). ${mode === 'replace' ? 'Toutes les données actuelles seront remplacées.' : 'Les services existants seront conservés ; vérifiez les doublons et homonymes.'} Faites une sauvegarde avant de continuer.`;
      if (!(await askConfirm('Vérifier l’import', summary, 'Importer', mode === 'replace'))) return;
      if (mode === 'replace') {
        state = incoming;
      } else {
        state = mergeInstanceState(state, incoming, { replaceDates: false });
      }
      dialog.close();
      await save();
      toast(
        mode === 'replace'
          ? 'Instance remplacée avec succès.'
          : 'Données de l’autre instance fusionnées avec succès.'
      );
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

function duplicateToNextWeekModal() {
  const source = weekShifts();
  if (!source.length) {
    return toast('Aucun service sur la semaine affichée à dupliquer.', 'warn');
  }
  const nextWeek = addDays(week, 7);
  const nextExistingCount = state.shifts.filter(
    s => s.date >= nextWeek && s.date < addDays(nextWeek, 7)
  ).length;

  open(
    'Dupliquer vers la semaine suivante',
    `<form id="dup-next-week-form">
      <p class="footnote st-3c9b16">Copie les <strong>${
        source.length
      } service(s)</strong> de la semaine du <strong>${fmt(week)} – ${fmt(
      addDays(week, 6)
    )}</strong> vers la semaine du <strong>${fmt(nextWeek)} – ${fmt(
      addDays(nextWeek, 6)
    )}</strong> (sans les heures réalisées).</p>

      <label class="checkline st-a7409f">
        <input type="checkbox" name="replaceNext" ${nextExistingCount ? 'checked' : ''}>
        Remplacer les services déjà présents sur la semaine suivante (${nextExistingCount} existant${
      nextExistingCount > 1 ? 's' : ''
    })
      </label>
      <label class="checkline">
        <input type="checkbox" name="goToNext" checked>
        Ouvrir directement la semaine suivante après la duplication
      </label>

      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Dupliquer sur la semaine suivante</button>
      </div>
    </form>`
  );

  $('#dup-next-week-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    let base = state.shifts;
    if (f.has('replaceNext')) {
      base = base.filter(s => !(s.date >= nextWeek && s.date < addDays(nextWeek, 7)));
    }
    const duplicated = source.map(s => ({
      id: id(),
      employeeId: s.employeeId,
      date: addDays(s.date, 7),
      role: s.role,
      start: s.start,
      end: s.end,
      pause: s.pause,
      pauseStart: s.pauseStart || '',
    }));
    state.shifts = [...base, ...duplicated];
    if (f.has('goToNext')) {
      week = nextWeek;
      monthOverride = '';
    }
    dialog.close();
    await save();
    toast(`${duplicated.length} service(s) dupliqué(s) sur la semaine du ${fmt(nextWeek)}.`);
  };
}

function rolesForm() {
  const renderRoleRow = (r = '', color = 'sage') => `
    <div class="role-edit-row" data-original="${esc(r)}">
      <input type="text" name="roleName" value="${esc(
        r
      )}" placeholder="Nom du poste" required maxlength="60">
      <select name="roleColor">
        ${Object.entries(ROLE_THEME_LABELS)
          .map(([k, lbl]) => opt(k, lbl, k === color))
          .join('')}
      </select>
      <button type="button" class="icon remove-role-row" aria-label="Retirer ce poste">×</button>
    </div>`;

  open(
    'Gérer et colorer les postes',
    `<form id="roles-form">
      <p class="footnote st-d8f2f7">Modifiez le nom d’un poste pour le renommer partout automatiquement, ou choisissez sa couleur d’affichage.</p>
      <div id="roles-rows" class="roles-editor">
        ${state.roles
          .map((r, idx) =>
            renderRoleRow(
              r,
              state.settings.roleColors?.[r] || ROLE_THEMES[idx % ROLE_THEMES.length]
            )
          )
          .join('')}
      </div>
      <button type="button" class="text-button" id="add-role-row">＋ Ajouter un poste</button>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );

  const form = $('#roles-form');
  $('#add-role-row', form).onclick = () => {
    $('#roles-rows', form).insertAdjacentHTML('beforeend', renderRoleRow('', 'sage'));
  };
  form.addEventListener('click', ev => {
    const rm = ev.target.closest('.remove-role-row');
    if (rm) rm.closest('.role-edit-row').remove();
  });

  form.onsubmit = async ev => {
    ev.preventDefault();
    const rows = $$('.role-edit-row', form);
    if (!rows.length) return toast('Conservez au moins un poste.', 'error');

    const renames = new Map();
    const nextRoles = [];
    const nextColors = {};

    for (const row of rows) {
      const original = row.dataset.original;
      const nextName = $('input[name="roleName"]', row).value.trim();
      const color = $('select[name="roleColor"]', row).value;
      if (!nextName) continue;
      if (nextRoles.includes(nextName)) {
        return toast(`Le poste « ${nextName} » est en doublon.`, 'error');
      }
      nextRoles.push(nextName);
      nextColors[nextName] = color;
      if (original && original !== nextName) renames.set(original, nextName);
    }

    // Vérifier qu'aucun poste supprimé n'est encore utilisé
    for (const oldRole of state.roles) {
      const targetRole = renames.get(oldRole) || oldRole;
      if (!nextRoles.includes(targetRole)) {
        const isUsed =
          state.shifts.some(s => s.role === oldRole) ||
          (state.openShifts || []).some(s => s.role === oldRole) ||
          state.requirements.some(r => r.role === oldRole) ||
          state.employees.some(e => e.roles.includes(oldRole));
        if (isUsed) {
          return toast(
            `Le poste « ${oldRole} » est utilisé : renommez-le plutôt que de le supprimer.`,
            'error'
          );
        }
      }
    }

    // Appliquer les renommages en cascade
    if (renames.size) {
      const mapRole = r => renames.get(r) || r;
      state.employees = state.employees.map(e => ({
        ...e,
        roles: [...new Set(e.roles.map(mapRole))],
      }));
      state.shifts = state.shifts.map(s => ({ ...s, role: mapRole(s.role) }));
      state.requirements = state.requirements.map(r => ({ ...r, role: mapRole(r.role) }));
      state.openShifts = (state.openShifts || []).map(s => ({ ...s, role: mapRole(s.role) }));
      state.templates = (state.templates || []).map(t => ({
        ...t,
        shifts: t.shifts.map(s => ({ ...s, role: mapRole(s.role) })),
      }));
    }

    state.roles = nextRoles;
    state.settings.roleColors = nextColors;
    if (roleFilter !== 'all' && !nextRoles.includes(roleFilter)) roleFilter = 'all';
    dialog.close();
    await save();
    toast('Postes mis à jour.');
  };
}

function simpleForm(kind, existing = null) {
  if (kind === 'roles') return rolesForm();
  let title;
  let fields;
  let submit;

  if (kind === 'general') {
    title = 'Paramètres de l’établissement';
    fields =
      input('Nom du restaurant', 'name', state.settings.name, 'text', 'required maxlength="100"') +
      input(
        'Repos minimal entre services (heures)',
        'rest',
        state.settings.minRestHours,
        'number',
        'min="0" max="48" step="0.25" required'
      ) +
      input(
        'Amplitude journalière maximale (heures)',
        'amp',
        state.settings.maxAmplitudeHours ?? 13,
        'number',
        'min="4" max="24" step="0.25" required'
      ) +
      input(
        'Effectif minimal simultané à l’ouverture (si pas de besoin détaillé)',
        'minOpenStaff',
        state.settings.minOpeningStaff ?? 1,
        'number',
        'min="1" max="50" step="1" required'
      ) +
      input(
        'Verrouillage automatique après inactivité (minutes, 0 = jamais)',
        'autoLock',
        state.settings.autoLockMinutes ?? 10,
        'number',
        'min="0" max="240" step="1" required'
      ) +
      input(
        'Charges patronales estimées (% du brut, pour le coût salarial)',
        'charges',
        state.settings.employerChargesPercent ?? 0,
        'number',
        'min="0" max="100" step="0.1" required'
      );
    submit = f => {
      state.settings.name = f.get('name').trim();
      state.settings.minRestHours = Number(f.get('rest'));
      state.settings.maxAmplitudeHours = Number(f.get('amp'));
      state.settings.minOpeningStaff = Math.max(1, Number(f.get('minOpenStaff') || 1));
      state.settings.autoLockMinutes = Math.min(240, Math.max(0, Math.round(Number(f.get('autoLock') ?? 10))));
      state.settings.employerChargesPercent = Math.min(100, Math.max(0, Number(f.get('charges') || 0)));
    };
  } else if (kind === 'payroll') {
    const p = payrollSettings(state.settings);
    title = 'Paramètres de paie (indicatifs)';
    fields =
      input('Durée légale hebdomadaire (h)', 'legal', p.legalWeeklyHours, 'number', 'min="1" max="48" step="0.5" required') +
      input('Fin de la 1re tranche d’heures sup. (h)', 't1', p.overtimeThresholds[0], 'number', 'min="1" max="60" step="0.5" required') +
      input('Fin de la 2e tranche (h)', 't2', p.overtimeThresholds[1], 'number', 'min="1" max="60" step="0.5" required') +
      input('Majoration 1re tranche (%)', 'r1', p.overtimeRates[0], 'number', 'min="0" max="200" step="1" required') +
      input('Majoration 2e tranche (%)', 'r2', p.overtimeRates[1], 'number', 'min="0" max="200" step="1" required') +
      input('Majoration au-delà (%)', 'r3', p.overtimeRates[2], 'number', 'min="0" max="200" step="1" required') +
      input('Heures complémentaires ≤ 10 % du contrat (%)', 'c1', p.complementaryRates[0], 'number', 'min="0" max="200" step="1" required') +
      input('Heures complémentaires au-delà (%)', 'c2', p.complementaryRates[1], 'number', 'min="0" max="200" step="1" required') +
      input('Début de la plage de nuit', 'nightStart', p.nightStart, 'time', 'required') +
      input('Fin de la plage de nuit', 'nightEnd', p.nightEnd, 'time', 'required') +
      select(
        'Décompte des congés payés',
        'cpMode',
        opt('ouvrables', 'Jours ouvrables (lundi → samedi, 2,5 par mois)', p.cpMode === 'ouvrables') +
          opt('ouvres', 'Jours ouvrés (lundi → vendredi, 2,08 par mois)', p.cpMode === 'ouvres')
      );
    submit = f => {
      const n = k => Number(f.get(k));
      if (!(n('t1') >= n('legal') && n('t2') >= n('t1'))) {
        throw new Error('Les tranches doivent être croissantes à partir de la durée légale.');
      }
      state.settings.payroll = {
        legalWeeklyHours: n('legal'),
        overtimeThresholds: [n('t1'), n('t2')],
        overtimeRates: [n('r1'), n('r2'), n('r3')],
        complementaryRates: [n('c1'), n('c2')],
        nightStart: f.get('nightStart'),
        nightEnd: f.get('nightEnd'),
        cpMode: f.get('cpMode') === 'ouvres' ? 'ouvres' : 'ouvrables',
      };
    };
  } else if (kind === 'closure') {
    title = existing ? 'Modifier la fermeture' : 'Fermeture exceptionnelle';
    fields =
      input('Date', 'date', existing?.date || week, 'date', 'required') +
      input(
        'Motif',
        'reason',
        existing?.reason || 'Fermeture exceptionnelle',
        'text',
        'required maxlength="120"'
      );
    submit = f => {
      const item = {
        id: existing?.id || id(),
        date: f.get('date'),
        reason: f.get('reason').trim(),
      };
      const list = state.settings.closures ?? [];
      state.settings.closures = existing
        ? list.map(x => (x.id === existing.id ? item : x))
        : [...list, item];
    };
  } else if (kind === 'absence') {
    if (!state.employees.length) {
      return toast('Ajoutez d’abord un employé.', 'warn');
    }
    title = existing ? 'Modifier l’absence' : 'Ajouter une absence';
    fields =
      select(
        'Employé',
        'employeeId',
        state.employees.map(e => opt(e.id, e.name, e.id === existing?.employeeId)).join('')
      ) +
      select(
        'Type d’absence',
        'type',
        Object.entries(ABSENCE_TYPES)
          .map(([k, lbl]) => opt(k, lbl, k === (existing?.type || 'cp')))
          .join('')
      ) +
      input('Du', 'start', existing?.start || week, 'date', 'required') +
      input('Au (inclus)', 'end', existing?.end || week, 'date', 'required') +
      input(
        'Précision facultative (jamais de donnée médicale)',
        'reason',
        existing?.reason && existing.reason !== 'Congés / Indisponibilité' ? existing.reason : '',
        'text',
        'maxlength="120"'
      );
    submit = f => {
      if (!f.get('employeeId') || f.get('end') < f.get('start')) {
        throw new Error('Vérifiez l’employé et l’ordre des dates.');
      }
      const item = {
        id: existing?.id || id(),
        employeeId: f.get('employeeId'),
        start: f.get('start'),
        end: f.get('end'),
        type: ABSENCE_TYPES[f.get('type')] ? f.get('type') : 'indispo',
        reason: f.get('reason').trim(),
      };
      state.absences = existing
        ? state.absences.map(x => (x.id === existing.id ? item : x))
        : [...state.absences, item];
    };
  } else {
    const isReq = kind === 'requirement';
    title = existing
      ? isReq
        ? 'Modifier le besoin'
        : 'Modifier la plage d’ouverture'
      : isReq
      ? 'Ajouter un besoin par service'
      : 'Ajouter une plage d’ouverture';
    fields =
      select(
        'Jour',
        'weekday',
        [1, 2, 3, 4, 5, 6, 0]
          .map(i => opt(i, days[i], i === (existing?.weekday ?? 1)))
          .join('')
      ) +
      (isReq
        ? select(
            'Poste',
            'role',
            state.roles.map(r => opt(r, r, r === existing?.role)).join('')
          )
        : '') +
      input('Début', 'start', existing?.start || '12:00', 'time', 'required') +
      input('Fin', 'end', existing?.end || '14:30', 'time', 'required') +
      (isReq
        ? input(
            'Personnes nécessaires',
            'count',
            existing?.count ?? 1,
            'number',
            'min="1" max="50" required'
          )
        : '');
    submit = f => {
      if (f.get('start') === f.get('end')) {
        throw new Error('Les horaires de début et de fin doivent être différents.');
      }
      const item = {
        id: existing?.id || id(),
        weekday: Number(f.get('weekday')),
        start: f.get('start'),
        end: f.get('end'),
      };
      if (isReq) {
        item.role = f.get('role');
        item.count = Number(f.get('count'));
        if (!item.role) throw new Error('Choisissez un poste.');
        state.requirements = existing
          ? state.requirements.map(x => (x.id === existing.id ? item : x))
          : [...state.requirements, item];
      } else {
        state.settings.opening = existing
          ? state.settings.opening.map(x => (x.id === existing.id ? item : x))
          : [...state.settings.opening, item];
      }
    };
  }

  open(
    title,
    `<form id="simple-form">
      <div class="form-grid">${fields}</div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );

  $('#simple-form').onsubmit = async ev => {
    ev.preventDefault();
    try {
      submit(new FormData(ev.target));
      dialog.close();
      await save();
      toast('Modifications enregistrées.');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

async function recoveryKeyForm() {
  let hasRecovery = false;
  try {
    hasRecovery = Boolean((await api('status')).hasRecovery);
  } catch {
    hasRecovery = false;
  }
  open(
    'Clé de secours',
    `<form id="recovery-key-form">
      <p class="footnote">La clé de secours permet de choisir un nouveau mot de passe si vous l’oubliez. Elle s’affiche <strong>une seule fois</strong> : notez-la sur papier ou dans un gestionnaire de mots de passe, jamais sur cet ordinateur.</p>
      ${hasRecovery ? '<p class="footnote"><strong>Une clé existe déjà.</strong> En créer une nouvelle rend l’ancienne inutilisable.</p>' : '<p class="footnote">Après sa création, les versions de RestoPlanning antérieures à celle-ci ne pourront plus ouvrir ce coffre.</p>'}
      <div class="form-grid">
        ${input('Mot de passe actuel', 'password', '', 'password', 'required minlength="10" maxlength="256" autocomplete="current-password"')}
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">${hasRecovery ? 'Remplacer la clé de secours' : 'Créer la clé de secours'}</button>
      </div>
    </form>`
  );
  $('#recovery-key-form').onsubmit = async ev => {
    ev.preventDefault();
    try {
      const { code } = await api('recovery-key', 'POST', { password: new FormData(ev.target).get('password') });
      modal.innerHTML = `<div class="modal-head"><div><span class="eyebrow">RESTOPLANNING</span><h2>Votre clé de secours</h2></div></div>
        <p class="footnote">Notez-la maintenant : elle ne sera plus jamais affichée.</p>
        <p class="recovery-code" aria-label="Clé de secours">${esc(code)}</p>
        <div class="form-actions">
          <button type="button" class="secondary" id="copy-recovery">Copier</button>
          <button type="button" class="primary" data-close>J’ai noté ma clé</button>
        </div>`;
      $('#copy-recovery', modal).onclick = async () => {
        try {
          await navigator.clipboard.writeText(code);
          toast('Clé copiée : collez-la dans votre gestionnaire de mots de passe, puis videz le presse-papiers.');
        } catch {
          toast('Copie impossible : recopiez la clé à la main.', 'warn');
        }
      };
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

function passwordForm() {
  open(
    'Changer le mot de passe',
    `<form id="password-form">
      <p class="footnote st-3c9b16">Vos données locales seront immédiatement re-chiffrées avec le nouveau mot de passe (10 caractères minimum). Conservez-le précieusement.</p>
      <div class="form-grid">
        ${input(
          'Mot de passe actuel',
          'currentPassword',
          '',
          'password',
          'required minlength="10" maxlength="256" autocomplete="current-password"'
        )}
        <div></div>
        ${input(
          'Nouveau mot de passe',
          'newPassword',
          '',
          'password',
          'required minlength="10" maxlength="256" autocomplete="new-password"'
        )}
        ${input(
          'Confirmer le nouveau mot de passe',
          'confirmPassword',
          '',
          'password',
          'required minlength="10" maxlength="256" autocomplete="new-password"'
        )}
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Mettre à jour le mot de passe</button>
      </div>
    </form>`
  );

  $('#password-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    if (f.get('newPassword') !== f.get('confirmPassword')) {
      return toast('La confirmation ne correspond pas au nouveau mot de passe.', 'error');
    }
    try {
      await api('password', 'POST', {
        currentPassword: f.get('currentPassword'),
        newPassword: f.get('newPassword'),
      });
      dialog.close();
      toast('Mot de passe modifié avec succès.');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

function validateActualsModal() {
  const todayStr = dateStr(new Date());
  const candidates = weekShifts().filter(s => !s.actualStart && !s.actualEnd);
  const upToToday = candidates.filter(s => s.date <= todayStr && hasShiftEnded(s));

  open(
    'Pointer les heures réalisées en lot',
    `<form id="batch-actuals-form">
      <p class="footnote st-3c9b16">Copie automatiquement les horaires prévus vers les horaires réalisés pour les services sans écart. Vous pourrez ensuite ajuster individuellement les retards ou heures supplémentaires.</p>
      <div class="form-grid">
        ${select(
          'Périmètre à valider',
          'scope',
          opt(
            'uptotoday',
            `Services terminés (${upToToday.length} non saisi(s))`,
            true
          )
        )}
      </div>
      <label class="checkline"><input type="checkbox" name="reviewed" required> J’ai vérifié les horaires et les pauses réellement prises pour les services sélectionnés.</label>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Valider le réalisé</button>
      </div>
    </form>`
  );

  $('#batch-actuals-form').onsubmit = async ev => {
    ev.preventDefault();
    if (!new FormData(ev.target).has('reviewed')) return toast('Confirmez la vérification des horaires et pauses.', 'warn');
    const targetIds = new Set(upToToday.map(s => s.id));
    if (!targetIds.size) {
      dialog.close();
      return toast('Tous les services de ce périmètre sont déjà renseignés.');
    }
    state.shifts = state.shifts.map(s =>
      targetIds.has(s.id)
        ? {
            ...s,
            actualStart: s.start,
            actualEnd: s.end,
            actualPause: s.pause || 0,
            actualVerified: true,
          }
        : s
    );
    dialog.close();
    await save();
    toast(`${targetIds.size} service(s) pointé(s) comme conformes.`);
  };
}

function reconciliationModal() {
  const now = new Date();
  const today = dateStr(now);
  const rows = weekShifts().map(s => ({ s, result: reconcileShift(s), category: reconciliationCategory(s, today, now) }));
  const missing = rows.filter(r => r.category === 'missing').length;
  const pending = rows.filter(r => r.category === 'unverified').length;
  const differences = rows.filter(r => r.result.deltaMinutes !== null && r.result.deltaMinutes !== 0).length;
  open('Rapprochement prévu / réalisé', `<p class="footnote">Semaine du ${esc(fmt(week))}. Un réalisé non renseigné n’est pas compté comme zéro ; les services futurs sont distingués.</p>
    <div class="shift-summary-box"><span>${missing} à renseigner</span><span>${pending} à valider</span><span>${differences} avec écart</span></div>
    ${select('Afficher', 'reconcileFilter', opt('all', 'Tous') + opt('missing', 'À renseigner') + opt('unverified', 'À valider') + opt('difference', 'Avec écart') + opt('future', 'Services futurs'))}
    <div id="reconcile-results"></div>`);
  const renderRows = filter => {
    const visible = rows.filter(r => filter === 'all' || (filter === 'difference' ? r.result.deltaMinutes !== null && r.result.deltaMinutes !== 0 : r.category === filter));
    $('#reconcile-results', modal).innerHTML = visible.length ? `<div class="reconcile-scroll"><table class="report-table reconcile-table"><thead><tr><th>Salarié / service</th><th>Prévu</th><th>Réalisé</th><th>Écart</th><th>État</th><th></th></tr></thead><tbody>${visible.map(({ s, result: r, category }) => `<tr><td><strong>${esc(eById(s.employeeId)?.name || 'Employé')}</strong><small>${esc(fmt(s.date))} · ${esc(s.role)}</small></td><td>${esc(s.start)}–${esc(s.end)}<small>${hours(r.plannedMinutes)} · pause ${Number(s.pause || 0)} min</small></td><td>${r.actualMinutes === null ? 'Non renseigné' : `${esc(s.actualStart)}–${esc(s.actualEnd)}<small>${hours(r.actualMinutes)} · pause ${Number(s.actualPause || 0)} min</small>`}</td><td>${r.deltaMinutes === null ? '—' : `${r.deltaMinutes > 0 ? '+' : r.deltaMinutes < 0 ? '−' : ''}${hours(Math.abs(r.deltaMinutes))}`}</td><td>${category === 'future' ? 'À venir' : r.actualMinutes === null ? 'À renseigner' : r.verified ? 'Validé' : 'À valider'}</td><td><button type="button" class="secondary small" data-reconcile-shift="${esc(s.id)}">Corriger</button></td></tr>`).join('')}</tbody></table></div>` : '<p>Aucun service pour ce filtre.</p>';
    $$('[data-reconcile-shift]', modal).forEach(button => button.onclick = () => {
      const shift = state.shifts.find(s => s.id === button.dataset.reconcileShift);
      if (!shift) return toast('Service introuvable.', 'warn');
      dialog.close();
      shiftForm(shift);
    });
  };
  $('select[name="reconcileFilter"]', modal).onchange = ev => renderRows(ev.target.value);
  renderRows('all');
}

function publicationReview() {
  const targetWeek = week;
  const unassigned = openShiftsForWeek();
  const uncovered = gaps();
  const warnings = legalTimeIssues();
  const shifts = weekShifts();
  const previous = state.publishedSnapshots?.[targetWeek];
  const changes = previous ? publicationChanges(previous, shifts) : [];
  const freeBreaks = shifts.filter(s => Number(s.pause || 0) > 0 && !s.pauseStart);
  open('Revue avant publication', `<p class="footnote">Semaine du ${esc(fmt(targetWeek))} : cette revue est une aide et ne garantit pas la conformité. La publication reste locale ; elle n’envoie pas le planning aux salariés.</p>
    <div class="shift-summary-box"><span>${shifts.length} service(s)</span><span>${unassigned.length} créneau(x) à pourvoir</span><span>${uncovered.length} manque(s) de couverture</span><span>${warnings.length} alerte(s)</span><span>${freeBreaks.length} pause(s) sans horaire</span></div>
    ${unassigned.length ? `<h3>À pourvoir</h3><ul>${unassigned.map(s => `<li>${esc(fmt(s.date))} · ${esc(s.role)} · ${esc(s.start)}–${esc(s.end)} <button type="button" class="text-button" data-review-open="${esc(s.id)}">Affecter</button></li>`).join('')}</ul>` : ''}
    ${uncovered.length ? `<h3>Besoins non couverts</h3><ul>${uncovered.map(g => `<li>${esc(fmt(g.date))} · ${esc(g.role)} · ${clock(g.start)}–${clock(g.end)} : ${g.missing} personne(s) <button type="button" class="text-button" data-review-gap="${addDays(g.date, Math.floor(g.start / 1440))}|${esc(g.role)}|${clock(g.start)}|${clock(g.end)}">Créer un créneau à pourvoir</button></li>`).join('')}</ul>` : ''}
    ${warnings.length ? `<h3>Alertes à vérifier</h3><ul>${warnings.map(x => `<li>${esc(eById(x.s.employeeId)?.name || 'Employé')} · ${esc(fmt(x.s.date))} : ${esc(x.message)} ${x.s.id ? `<button type="button" class="text-button" data-review-shift="${esc(x.s.id)}">Ouvrir</button>` : ''}</li>`).join('')}</ul>` : ''}
    ${!state.requirements.length ? '<p class="footnote">Aucun besoin par poste n’est configuré ; la couverture ne peut pas être évaluée.</p>' : ''}
    <h3>Depuis la dernière publication</h3><p>${previous ? `${changes.length} modification(s) du planning.` : 'Aucune version publiée précédemment.'}</p>
    ${changes.length ? `<ul>${changes.map(({ type, shift }) => `<li>${esc(type)} : ${esc(eById(shift.employeeId)?.name || 'Employé')} · ${esc(fmt(shift.date))} ${esc(shift.start)}–${esc(shift.end)}</li>`).join('')}</ul>` : ''}
    <div class="form-actions"><button type="button" class="secondary" data-close>Retour</button><button type="button" class="primary" id="confirm-publish">Publier localement</button></div>`);
  $('#confirm-publish', modal).onclick = async () => {
    if (week !== targetWeek || state.published.includes(targetWeek)) return toast('La semaine a changé ; recommencez la revue.', 'warn');
    state.published.push(targetWeek);
    (state.publishedSnapshots ??= {})[targetWeek] = structuredClone(weekShifts());
    (state.publishedAt ??= {})[targetWeek] = new Date().toISOString();
    dialog.close();
    await save();
    toast('Planning de la semaine publié localement.');
  };
  $$('[data-review-open]', modal).forEach(b => b.onclick = () => assignOpenShift(b.dataset.reviewOpen, publicationReview));
  $$('[data-review-shift]', modal).forEach(b => b.onclick = () => {
    const shift = state.shifts.find(s => s.id === b.dataset.reviewShift);
    if (shift) shiftForm(shift, publicationReview);
  });
  $$('[data-review-gap]', modal).forEach(b => b.onclick = () => {
    const [date, role, start, end] = b.dataset.reviewGap.split('|');
    openShiftForm({ date, role, start, end }, publicationReview);
  });
}

function download(filename, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function safeCsvCell(x) {
  const v = String(x ?? '');
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

function encodeCsv(rows) {
  return (
    '\ufeff' +
    rows
      .map(r => r.map(x => '"' + String(safeCsvCell(x)).replaceAll('"', '""') + '"').join(';'))
      .join('\r\n')
  );
}

function csvWeek(withCosts = false) {
  const rows = [
    [
      'Employé',
      'Contrat',
      'Date',
      'Poste',
      'Début prévu',
      'Fin prévue',
      'Pause prévue (min)',
      'Heures prévues',
      'Début réalisé',
      'Fin réalisée',
      'Pause réalisée (min)',
      'Heures réalisées',
      'Repas HCR',
      'Commentaire',
      ...(withCosts ? ['Coût prévu estimé (€)'] : []),
    ],
  ];
  for (const s of weekShifts().sort((a, b) => a.date.localeCompare(b.date))) {
    const emp = eById(s.employeeId);
    rows.push([
      emp?.name || 'Inconnu',
      CONTRACT_TYPES[emp?.contractType || 'fulltime'],
      s.date,
      s.role,
      s.start,
      s.end,
      s.pause,
      (duration(s.start, s.end, s.pause) / 60).toFixed(2),
      s.actualStart || '',
      s.actualEnd || '',
      s.actualStart ? s.actualPause : '',
      s.actualStart && s.actualEnd
        ? (duration(s.actualStart, s.actualEnd, s.actualPause) / 60).toFixed(2)
        : '',
      mealCount(
        s.actualStart && s.actualEnd
          ? { ...s, start: s.actualStart, end: s.actualEnd, pause: s.actualPause }
          : s
      ),
      s.actualReason || '',
      ...(withCosts
        ? [
            emp && Number(emp.hourlyRate) > 0
              ? laborCost(duration(s.start, s.end, s.pause), emp, state.settings).toFixed(2)
              : '',
          ]
        : []),
    ]);
  }
  download(`heures-semaine-${week}.csv`, encodeCsv(rows), 'text/csv;charset=utf-8');
  toast('Export CSV hebdomadaire téléchargé.');
}

async function exportPdf(defaultName = `planning-${week}.pdf`) {
  if (globalThis.restoDesktop?.exportPdf) {
    try {
      const res = await globalThis.restoDesktop.exportPdf(defaultName);
      if (res?.saved) toast('PDF enregistré avec succès.');
      return;
    } catch {
      // Repli impression standard
    }
  }
  window.print();
}

function employeeView(e) {
  if (!e) return;
  const from = week;
  const to = addDays(week, 7);
  const ss = overlappingWeekShifts()
    .filter(s => s.employeeId === e.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const plannedMin = Math.round(ss.reduce((a, s) => a + periodMinutes(s, from, to), 0));
  const actualMin = Math.round(
    ss
      .filter(s => s.actualStart && s.actualEnd)
      .reduce(
        (a, s) =>
          a +
          periodMinutes(
            { ...s, start: s.actualStart, end: s.actualEnd, pause: s.actualPause, pauseStart: '' },
            from,
            to
          ),
        0
      )
  );
  const meals = ss.reduce((a, s) => a + mealCount(s), 0);

  open(
    'Planning de ' + esc(e.name),
    `<div class="employee-detail">
      <p>${esc(e.roles.join(' · '))} · ${esc(CONTRACT_TYPES[e.contractType || 'fulltime'])}${
      e.contractType === 'extra' ? '' : ` (${e.contractHours} h / sem.)`
    }</p>
      <div class="st-6a11a0">${weekbar()}</div>
      ${
        ss.length
          ? ss
              .map(
                s => `
          <div class="setting-line">
            <span><strong>${days[day(s.date)]} ${fmt(s.date)}</strong> · ${esc(
                  s.role
                )}<small>${esc(s.start)} – ${esc(s.end)} · pause ${s.pause} min${
                  s.pauseStart ? ' dès ' + esc(s.pauseStart) : ''
                }</small></span>
            <strong>${hours(Math.round(periodMinutes(s, from, to)))}</strong>
          </div>`
              )
              .join('')
          : '<p class="footnote">Aucun service planifié sur cette semaine.</p>'
      }
      <div class="shift-summary-box">
        <span>Planifié : <strong>${hours(plannedMin)}</strong></span>
        <span>Réalisé : <strong>${hours(actualMin)}</strong></span>
        <span>Repas HCR : <strong>${meals}</strong></span>
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-action="print-individual">Exporter PDF individuel</button>
        <button type="button" class="secondary" data-action="ics-individual" title="8 semaines à partir de la semaine affichée, à importer dans le calendrier du téléphone">Calendrier (.ics)</button>
        <button type="button" class="secondary" data-action="gdpr-export" title="Droit d’accès : toutes les données enregistrées sur ce salarié">Données personnelles</button>
        <button type="button" class="secondary danger" data-action="gdpr-delete">Supprimer définitivement</button>
        <button type="button" class="primary" data-close>Fermer</button>
      </div>
    </div>`
  );
  activeEmployeeModalId = e.id;
}

function staffingAdvisorModal() {
  const diag = analyzeStaffing(state, week);
  const plannedGaps = gaps();
  open(
    `Diagnostic d’effectif & Heures supplémentaires (${fmt(week)} – ${fmt(addDays(week, 6))})`,
    `${
      !diag.configured
        ? '<p class="footnote">Configurez d’abord vos horaires d’ouverture ou vos besoins par service dans l’onglet Restaurant.</p>'
        : `
      <div class="advisor-cards st-a18ac8">
        <div class="advisor-card">
          <span>VOLUME À COUVRIR</span>
          <strong>${hours(diag.totalNeededMinutes)}</strong>
          <small>Contrats disponibles : ${hours(
            diag.contractCapacityMinutes + diag.extraCapacityMinutes
          )}</small>
        </div>
        <div class="advisor-card ${
          diag.minimumLegalStaffMissing > 0
            ? 'highlight-danger'
            : diag.missingStaffCount > 0
            ? 'highlight-warn'
            : ''
        }">
          <span>PERSONNEL MANQUANT</span>
          <strong>+${diag.missingStaffCount} pers.</strong>
          <small>${
            diag.minimumLegalStaffMissing > 0
              ? `Renfort à étudier : +${diag.minimumLegalStaffMissing} pers.`
              : 'Pour couvrir sans heures sup.'
          }</small>
        </div>
        <div class="advisor-card ${
          diag.unabsorbableMinutes > 0
            ? 'highlight-danger'
            : diag.overtimeNeededMinutes > 0
            ? 'highlight-warn'
            : ''
        }">
          <span>HEURES SUP. SI 0 RECRUTEMENT</span>
          <strong>${hours(diag.overtimeNeededMinutes)}</strong>
          <small>Potentiellement absorbable : ${hours(diag.absorbableOvertimeMinutes)}${
            diag.unabsorbableMinutes > 0
              ? ` (${hours(diag.unabsorbableMinutes)} hors plafond)`
              : ''
          }</small>
        </div>
      </div>

      <h3 class="st-6f151e">Manques dans le planning actuel</h3>
      <p class="footnote">Besoins par poste configurés uniquement ; une pause sans horaire précis ne peut pas être déduite de la couverture.</p>
      ${plannedGaps.length
        ? `<ul class="advisor-list">${plannedGaps.map(g => `<li>${esc(days[day(g.date)])} ${esc(fmt(g.date))} · ${esc(g.role)} · ${clock(g.start)}–${clock(g.end)} : ${g.missing} personne(s) manquante(s)</li>`).join('')}</ul>`
        : `<p>${state.requirements.length ? 'Aucun manque détecté sur les besoins saisis.' : 'Aucun besoin par poste configuré.'}</p>`}

      <h3 class="st-6bfd51">Synthèse par poste / ouverture</h3>
      <table class="report-table">
        <thead>
          <tr>
            <th>Poste</th>
            <th>À couvrir</th>
            <th>Contrats dispo.</th>
            <th>Pers. manquantes</th>
            <th>Heures sup. requises</th>
            <th>Estimation</th>
          </tr>
        </thead>
        <tbody>
          ${diag.byRole
            .map(
              r => `
            <tr>
              <td><strong>${esc(r.role)}</strong><small>${r.openDaysCount} j/sem. · ${
                r.qualifiedCount
              } qualifié(s)</small></td>
              <td>${hours(r.neededMinutes)}</td>
              <td>${hours(r.coveredByContractMinutes + r.coveredByExtrasMinutes)}</td>
              <td><strong>${
                r.missingStaffRecommended > 0 ? `+${r.missingStaffRecommended} pers.` : '0'
              }</strong></td>
              <td><strong>${hours(r.overtimeNeededMinutes)}</strong></td>
              <td>${
                r.unabsorbableMinutes === 0 && r.mandatoryStaffEvenWithOvertime === 0
                  ? '<span class="pill success">Volume potentiellement absorbable</span>'
                  : `<span class="pill danger-pill">Renfort min. +${r.mandatoryStaffEvenWithOvertime} pers.</span>`
              }</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      ${
        diag.overtimeBreakdown.length
          ? `<h3 class="st-6f151e">Réserve théorique par salarié</h3>
            <table class="report-table">
              <thead>
                <tr>
                  <th>Salarié</th>
                  <th>Contrat</th>
                  <th>Plafond du modèle</th>
                  <th>Marge H. sup. max</th>
                  <th>H. sup. mobilisées (simul.)</th>
                </tr>
              </thead>
              <tbody>
                ${diag.overtimeBreakdown
                  .map(
                    b => `
                  <tr>
                    <td><strong>${esc(b.name)}</strong><small>${esc(
                      b.roles.join(' · ')
                    )}</small></td>
                    <td>${hours(b.contractMinutes)}</td>
                    <td>${hours(b.maxLegalMinutes)}</td>
                    <td>${hours(b.maxOvertimeMinutes)}</td>
                    <td><strong>${hours(b.suggestedOvertimeMinutes)}</strong></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
          : ''
      }
      <p class="footnote">Hypothèses simplifiées : 48 h/semaine, limite journalière configurée, 6 jours travaillés (5 pour un mineur ou un apprenti d’âge inconnu), et jusqu’à un tiers d’heures complémentaires. Elles ne vérifient ni les accords applicables ni la couverture à chaque instant. Faites vérifier le résultat et les pauses avant publication.</p>`
    }
    <div class="form-actions">
      <button type="button" class="primary" data-close>Fermer</button>
    </div>`
  );
}

function monthlyModal() {
  const defaultMonth = activeMonthStr();
  open(
    'Bilan mensuel & Export comptable',
    `<form id="monthly-form">
      <div class="form-grid">
        ${input('Mois analysé', 'month', defaultMonth, 'month', 'required')}
      </div>
      <div class="form-actions st-002535">
        <label class="inline-check"><input type="checkbox" name="withCosts"> Inclure taux horaires, coûts et CA</label>
        <button type="button" class="secondary" id="export-monthly-csv">Exporter CSV paie du mois</button>
        <button type="button" class="secondary" id="export-payroll-csv">Export paie détaillé (CSV)</button>
        <button class="primary">Actualiser</button>
      </div>
    </form>
    <div id="monthly-results"></div>
    <div id="payroll-results"></div>
    <div id="month-closing"></div>`
  );

  const computeMonthStats = month => {
    const from = month + '-01';
    const d = new Date(from + 'T12:00:00');
    d.setMonth(d.getMonth() + 1);
    const to = dateStr(d);
    return {
      from,
      to,
      rows: state.employees.map(e => {
        const all = state.shifts.filter(s => s.employeeId === e.id);
        const touching = all.filter(s => periodMinutes(s, from, to) > 0);
        const planned = Math.round(all.reduce((a, s) => a + periodMinutes(s, from, to), 0));
        const actual = Math.round(
          all
            .filter(s => s.actualStart && s.actualEnd)
            .reduce(
              (a, s) =>
                a +
                periodMinutes(
                  {
                    ...s,
                    start: s.actualStart,
                    end: s.actualEnd,
                    pause: s.actualPause,
                    pauseStart: '',
                  },
                  from,
                  to
                ),
              0
            )
        );
        const meals = touching.reduce(
          (a, s) =>
            a +
            mealCount(
              s.actualStart && s.actualEnd
                ? { ...s, start: s.actualStart, end: s.actualEnd, pause: s.actualPause }
                : s
            ),
          0
        );
        const monthlyContractMin =
          e.contractType === 'extra' ? 0 : Math.round(((Number(e.contractHours) * 52) / 12) * 60);
        const effective = monthHoursSummary(state.shifts, e.id, month).effectiveMinutes;
        return {
          e,
          shiftsCount: touching.length,
          planned,
          actual,
          meals,
          monthlyContractMin,
          plannedCost: laborCost(planned, e, state.settings),
          effectiveCost: laborCost(effective, e, state.settings),
        };
      }),
    };
  };

  const payrollRows = month =>
    state.employees
      .filter(e => e.active || state.shifts.some(x => x.employeeId === e.id && x.date.startsWith(month)))
      .map(e => ({ e, p: payrollBreakdown(state, e, month) }));

  const renderPayroll = month => {
    const cfg = payrollSettings(state.settings);
    const rows = payrollRows(month);
    const abs = r =>
      Object.entries(r.p.absenceDays)
        .map(([t, n]) => `${esc(absenceTypeLabel(t))} : ${n} j`)
        .join('<br>') || '—';
    const tier = (r, i) => (r.p.extraKind === 'none' ? '—' : hours(r.p.extraTiers[i]));
    $('#payroll-results', modal).innerHTML = rows.length
      ? `<h3 class="st-6f151e">Détail paie (indicatif)</h3>
      <table class="report-table">
        <thead><tr><th>Salarié</th><th>Nuit</th><th>Dimanche</th><th>Férié</th><th>Sup./compl. 1</th><th>Sup./compl. 2</th><th>Sup. 3</th><th>Absences</th><th>Solde CP</th></tr></thead>
        <tbody>${rows
          .map(
            r => `<tr>
          <td><strong>${name(r.e)}</strong><small>${r.p.extraKind === 'complementary' ? 'heures complémentaires' : r.p.extraKind === 'overtime' ? 'heures supplémentaires' : 'sans majoration calculée'}</small></td>
          <td>${hours(r.p.night)}</td><td>${hours(r.p.sunday)}</td>
          <td>${hours(r.p.holiday)}${r.p.holidaysWorked ? `<small>${r.p.holidaysWorked} jour(s)</small>` : ''}</td>
          <td>${tier(r, 0)}</td><td>${tier(r, 1)}</td><td>${r.p.extraKind === 'overtime' ? hours(r.p.extraTiers[2]) : '—'}</td>
          <td>${abs(r)}</td>
          <td>${r.p.cp ? `${String(r.p.cp.remaining).replace('.', ',')} j<small>pris ${r.p.cp.taken} · acquis ${String(r.p.cp.acquired).replace('.', ',')}</small>` : '<small>Compteur non initialisé</small>'}</td>
        </tr>`
          )
          .join('')}</tbody>
      </table>
      <p class="footnote">Heures sup. : tranches ${cfg.legalWeeklyHours}→${cfg.overtimeThresholds[0]} h (+${cfg.overtimeRates[0]} %), ${cfg.overtimeThresholds[0]}→${cfg.overtimeThresholds[1]} h (+${cfg.overtimeRates[1]} %), au-delà (+${cfg.overtimeRates[2]} %), par semaine du lundi au dimanche rattachée au mois de son dimanche. Nuit : ${esc(cfg.nightStart)}–${esc(cfg.nightEnd)}. Réalisé utilisé quand il est saisi. Calcul indicatif à faire valider par votre cabinet de paie.</p>`
      : '';
  };

  const renderClosing = month => {
    const isClosed = (state.closedMonths || []).includes(month);
    $('#month-closing', modal).innerHTML = isClosed
      ? `<div class="notice"><span><strong>Mois clôturé.</strong> Les services de ce mois ne peuvent plus être modifiés.</span></div>
         <div class="form-grid">${input('Motif de réouverture', 'reopenReason', '', 'text', 'maxlength="200" id="reopen-reason"')}</div>
         <div class="form-actions"><button type="button" class="secondary" id="reopen-month">Rouvrir le mois</button></div>`
      : `<div class="form-actions"><button type="button" class="secondary" id="close-month">Clôturer ce mois (fige le réalisé)</button></div>`;
    const closeBtn = $('#close-month', modal);
    if (closeBtn)
      closeBtn.onclick = async () => {
        if (!(await askConfirm('Clôturer le mois', `Les services de ${month} ne pourront plus être modifiés sans réouverture motivée. Vérifiez d’abord le réalisé.`, 'Clôturer'))) return;
        state.closedMonths = [...new Set([...(state.closedMonths || []), month])].sort();
        state.history = [...(state.history || []), { type: 'Clôture du mois', date: month, note: 'Bilan validé', at: new Date().toISOString() }].slice(-2000);
        await save();
        monthlyModal();
        $('#monthly-form').elements.month.value = month;
        $('#monthly-form').requestSubmit();
      };
    const reopenBtn = $('#reopen-month', modal);
    if (reopenBtn)
      reopenBtn.onclick = async () => {
        const reason = String($('#reopen-reason', modal)?.value || '').trim();
        if (!reason) return toast('Indiquez le motif de réouverture.', 'warn');
        state.closedMonths = (state.closedMonths || []).filter(m => m !== month);
        state.history = [...(state.history || []), { type: 'Réouverture du mois', date: month, note: reason, at: new Date().toISOString() }].slice(-2000);
        await save();
        monthlyModal();
        $('#monthly-form').elements.month.value = month;
        $('#monthly-form').requestSubmit();
      };
  };

  const renderMonth = month => {
    renderPayroll(month);
    renderClosing(month);
    const { rows, from, to } = computeMonthStats(month);
    const withCost = hasLaborCost(rows.map(r => r.e));
    const ratio = withCost ? periodLaborRatio(state, from, to) : null;
    if (!rows.length) {
      $('#monthly-results', modal).innerHTML = '<p class="footnote">Aucun employé enregistré.</p>';
      return;
    }
    $('#monthly-results', modal).innerHTML = `
      <table class="report-table">
        <thead>
          <tr>
            <th>Salarié</th>
            <th>Base mensuelle</th>
            <th>Prévu</th>
            <th>Réalisé</th>
            <th>Écart (Réal. − Prévu)</th>
            <th>Repas HCR</th>
            ${withCost ? '<th>Coût prévu</th><th>Coût réalisé/prévu</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              r => `
            <tr>
              <td><strong>${name(r.e)}</strong><small>${r.shiftsCount} service(s)</small></td>
              <td>${r.e.contractType === 'extra' ? 'Extra' : hours(r.monthlyContractMin)}</td>
              <td>${hours(r.planned)}</td>
              <td><strong>${hours(r.actual)}</strong></td>
              <td>${r.actual >= r.planned ? '+' : '−'}${hours(Math.abs(r.actual - r.planned))}</td>
              <td>${r.meals}</td>
              ${withCost ? (Number(r.e.hourlyRate) > 0 ? `<td>${euros(r.plannedCost)}</td><td><strong>${euros(r.effectiveCost)}</strong></td>` : '<td colspan="2"><small>Sans taux</small></td>') : ''}
            </tr>`
            )
            .join('')}
        </tbody>
        ${withCost ? `<tfoot><tr><th colspan="6">Coût salarial estimé du mois</th><td>${euros(rows.reduce((a, r) => a + r.plannedCost, 0))}</td><td><strong>${euros(rows.reduce((a, r) => a + r.effectiveCost, 0))}</strong></td></tr></tfoot>` : ''}
      </table>
      ${withCost ? `<p class="footnote">Coût estimé = heures × taux horaire brut${Number(state.settings.employerChargesPercent) ? ` × (1 + ${Number(state.settings.employerChargesPercent)} % de charges)` : ' (charges patronales non renseignées dans Restaurant → Paramètres)'}. Hors primes, majorations et avantages en nature ; ce n’est pas un calcul de paie. « Réalisé/prévu » utilise le réalisé quand il est saisi, sinon le prévu.</p>` : ''}
      ${ratio ? `<p class="footnote"><strong>Ratio masse salariale / CA : ${ratio.ratio === null ? 'CA non saisi' : `${ratio.ratio.toFixed(1).replace('.', ',')} %`}</strong>${ratio.ratio === null ? ' (Planning → Outils du planning → Chiffre d’affaires).' : ` — CA ${euros(ratio.revenue)} sur ${ratio.days} jour(s), masse salariale ${euros(ratio.cost)} sur ces jours${Number(state.settings.laborRatioTarget) ? ` · objectif ${Number(state.settings.laborRatioTarget)} %` : ''}.`}</p>` : ''}`;
  };

  const form = $('#monthly-form');
  form.onsubmit = ev => {
    ev.preventDefault();
    renderMonth(new FormData(form).get('month'));
  };
  $('#export-monthly-csv', modal).onclick = () => {
    const month = form.elements.month.value;
    const withCosts = form.elements.withCosts.checked;
    const { rows } = computeMonthStats(month);
    const csvRows = [
      [
        'Mois',
        'Salarié',
        'Type contrat',
        'Base mensuelle (h)',
        'Nombre services',
        'Heures prévues',
        'Heures réalisées',
        'Écart réalisé vs prévu (h)',
        'Repas HCR estimés',
        'Taux horaire brut (€)',
        'Coût prévu estimé (€)',
        'Coût réalisé/prévu estimé (€)',
        'CA du mois (€ HT)',
        'Ratio MS / CA (%)',
      ],
      ...rows.map(r => [
        month,
        r.e.name,
        CONTRACT_TYPES[r.e.contractType || 'fulltime'],
        r.e.contractType === 'extra' ? '0.00' : (r.monthlyContractMin / 60).toFixed(2),
        r.shiftsCount,
        (r.planned / 60).toFixed(2),
        (r.actual / 60).toFixed(2),
        ((r.actual - r.planned) / 60).toFixed(2),
        r.meals,
        Number(r.e.hourlyRate) > 0 ? Number(r.e.hourlyRate).toFixed(2) : '',
        Number(r.e.hourlyRate) > 0 ? r.plannedCost.toFixed(2) : '',
        Number(r.e.hourlyRate) > 0 ? r.effectiveCost.toFixed(2) : '',
        '',
        '',
      ]),
    ];
    const pr = periodLaborRatio(state, monthBounds(month)[0], monthBounds(month)[1]);
    csvRows.push([
      month,
      'Total établissement',
      '',
      '',
      rows.reduce((a, r) => a + r.shiftsCount, 0),
      (rows.reduce((a, r) => a + r.planned, 0) / 60).toFixed(2),
      (rows.reduce((a, r) => a + r.actual, 0) / 60).toFixed(2),
      (rows.reduce((a, r) => a + r.actual - r.planned, 0) / 60).toFixed(2),
      rows.reduce((a, r) => a + r.meals, 0),
      '',
      rows.reduce((a, r) => a + r.plannedCost, 0).toFixed(2),
      rows.reduce((a, r) => a + r.effectiveCost, 0).toFixed(2),
      pr.revenue ? pr.revenue.toFixed(2) : '',
      pr.ratio === null ? '' : pr.ratio.toFixed(1),
    ]);
    // Les 9 premières colonnes (heures, repas) ne contiennent aucune donnée financière.
    const out = withCosts ? csvRows : csvRows.map(r => r.slice(0, 9));
    download(`bilan-paie-${month}.csv`, encodeCsv(out), 'text/csv;charset=utf-8');
    toast(`Bilan CSV ${month} exporté.`);
  };
  $('#export-payroll-csv', modal).onclick = () => {
    const month = form.elements.month.value;
    const cfg = payrollSettings(state.settings);
    const h2 = m => (m / 60).toFixed(2);
    const types = Object.keys(ABSENCE_TYPES);
    const csvRows = [
      [
        'Mois', 'Salarié', 'Type contrat', 'Heures contrat / sem.', 'Heures travaillées',
        'dont nuit', 'dont dimanche', 'dont jours fériés', 'Jours fériés travaillés',
        `Heures sup. ${cfg.legalWeeklyHours}-${cfg.overtimeThresholds[0]} h (+${cfg.overtimeRates[0]} %)`,
        `Heures sup. ${cfg.overtimeThresholds[0]}-${cfg.overtimeThresholds[1]} h (+${cfg.overtimeRates[1]} %)`,
        `Heures sup. > ${cfg.overtimeThresholds[1]} h (+${cfg.overtimeRates[2]} %)`,
        `Heures compl. <= 10 % (+${cfg.complementaryRates[0]} %)`,
        `Heures compl. > 10 % (+${cfg.complementaryRates[1]} %)`,
        ...types.map(t => `Absence ${ABSENCE_TYPES[t]} (j${t === 'cp' ? ` ${cfg.cpMode}` : ''})`),
        'Solde CP estimé (j)', 'Repas HCR',
      ],
      ...payrollRows(month).map(({ e, p }) => [
        month, e.name, CONTRACT_TYPES[e.contractType || 'fulltime'], e.contractHours ?? '', h2(p.worked),
        h2(p.night), h2(p.sunday), h2(p.holiday), p.holidaysWorked,
        p.extraKind === 'overtime' ? h2(p.extraTiers[0]) : '',
        p.extraKind === 'overtime' ? h2(p.extraTiers[1]) : '',
        p.extraKind === 'overtime' ? h2(p.extraTiers[2]) : '',
        p.extraKind === 'complementary' ? h2(p.extraTiers[0]) : '',
        p.extraKind === 'complementary' ? h2(p.extraTiers[1]) : '',
        ...types.map(t => p.absenceDays[t] || ''),
        p.cp ? p.cp.remaining : '', p.meals,
      ]),
    ];
    download(`paie-detail-${month}.csv`, encodeCsv(csvRows), 'text/csv;charset=utf-8');
    toast(`Export paie détaillé ${month} prêt (indicatif).`);
  };

  renderMonth(defaultMonth);
}

async function generateAction() {
  if (!state.requirements.length) {
    return toast('Ajoutez d’abord vos besoins par poste dans l’onglet Restaurant.', 'warn');
  }
  open(
    'Proposer des scénarios de planning',
    `<form id="scenario-form">
      <p class="footnote st-3c9b16">Les services déjà en place sont intégralement préservés. Comparez plusieurs variantes avant d’en appliquer une.</p>
      <div class="form-grid">
        ${select(
          'Période à compléter',
          'period',
          opt('week', 'Toute la semaine') +
            Array.from({ length: 7 }, (_, i) => {
              const d = addDays(week, i);
              return opt(d, days[day(d)] + ' ' + fmt(d));
            }).join('')
        )}
        ${select(
          'Nombre de propositions',
          'count',
          opt('2', '2 scénarios') + opt('3', '3 scénarios', true)
        )}
        ${select(
          'Priorité d’optimisation',
          'objective',
          opt('balance', 'Équilibrer les heures entre titulaires') +
            opt('limit-cuts', 'Limiter les coupures') +
            opt('minimize-extras', 'Privilégier l’équipe fixe avant les extras')
        )}
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Comparer les propositions</button>
      </div>
    </form>`
  );

  $('#scenario-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const date = f.get('period') === 'week' ? null : f.get('period');
    const count = Number(f.get('count'));
    const objective = f.get('objective');
    try {
      const snapshot = JSON.stringify(state);
      const result = await api('generate', 'POST', { week, date, count, objective });
      const scenarios = result.scenarios;
      open(
        'Comparer les scénarios',
        `<p class="footnote st-53896a">${
          date
            ? 'Journée du ' + fmt(date)
            : 'Semaine du ' + fmt(week) + ' au ' + fmt(addDays(week, 6))
        } · ${
          scenarios.length < count
            ? `Seules ${scenarios.length} variante(s) distincte(s) ont été trouvées.`
            : `${scenarios.length} variantes proposées.`
        }</p>
        <div class="scenario-list">
          ${scenarios
            .map(
              (scenario, i) => `
            <section class="scenario">
              <div class="scenario-heading">
                <div>
                  <h3>Scénario ${i + 1}</h3>
                  <span>${scenario.added.length} service(s) proposé(s) · ${
                scenario.gaps.length
              } créneau(x) restant(s)</span>
                </div>
                <button type="button" class="primary small" data-apply-scenario="${i}" ${
                !scenario.added.length ? 'disabled' : ''
              }>Appliquer</button>
              </div>
              ${
                scenario.added.length
                  ? scenario.added
                      .map(
                        s =>
                          `<div class="scenario-line"><strong>${name(
                            eById(s.employeeId)
                          )}</strong><span>${short[day(s.date)]} ${fmt(s.date)} · ${esc(
                            s.role
                          )} · ${esc(s.start)}–${esc(s.end)}${
                            s.pause ? ` (${s.pause}m pause)` : ''
                          }</span></div>`
                      )
                      .join('')
                  : '<p class="footnote">Aucun service supplémentaire compatible.</p>'
              }
              ${
                scenario.gaps.length
                  ? `<div class="scenario-gaps"><strong>Renforts encore nécessaires</strong>${scenario.gaps
                      .map(
                        g =>
                          `<div>• ${short[day(g.date)]} ${fmt(g.date)} · ${esc(g.role)} · ${clock(
                            g.start
                          )}–${clock(g.end)} : ${g.missing} pers.</div>`
                      )
                      .join('')}</div>`
                  : '<p class="scenario-covered">✓ Tous les besoins de la période sont couverts.</p>'
              }
            </section>`
            )
            .join('')}
        </div>
        <div class="form-actions"><button type="button" class="secondary" data-close>Fermer</button></div>`
      );

      $$('[data-apply-scenario]', modal).forEach(button => {
        button.addEventListener('click', async () => {
          try {
            const current = await api('state');
            if (JSON.stringify(current) !== snapshot) {
              dialog.close();
              state = current;
              savedState = structuredClone(current);
              notice = 'Les données ont changé entre-temps : regénérez les scénarios.';
              render();
              return;
            }
            const chosen = scenarios[Number(button.dataset.applyScenario)];
            state.shifts.push(...chosen.added);
            notice = `${chosen.added.length} service(s) ajouté(s). ${chosen.gaps.length} créneau(x) restent à couvrir.`;
            dialog.close();
            await save();
          } catch (e) {
            toast(e.message, 'error');
          }
        });
      });
    } catch (e) {
      toast(e.message, 'error');
    }
  };
}

function handleWeekNavigation(action) {
  if (action === 'prev') week = addDays(week, -7);
  else if (action === 'next') week = addDays(week, 7);
  else if (action === 'today') week = monday(new Date());
  else return false;
  monthOverride = '';
  render();
  if (dialog.open && activeEmployeeModalId) {
    employeeView(eById(activeEmployeeModalId));
  }
  return true;
}

// Événements globaux de l'application
app.addEventListener('click', async ev => {
  if (!state) return; // Écran de connexion : son formulaire gère ses propres actions
  const quickDel = ev.target.closest('[data-quick-del]');
  if (quickDel?.dataset?.quickDel) {
    ev.stopPropagation?.();
    state.shifts = state.shifts.filter(s => s.id !== quickDel.dataset.quickDel);
    await save();
    return;
  }

  const slotChip = ev.target.closest('[data-slot-key]');
  if (slotChip?.dataset?.slotKey) {
    const k = slotChip.dataset.slotKey;
    activeBrushKey = activeBrushKey === k ? '' : k;
    render();
    return;
  }

  if (ev.target.closest('[data-clear-brush]')?.hasAttribute?.('data-clear-brush')) {
    activeBrushKey = '';
    render();
    return;
  }

  // En mode Pinceau actif : cliquer sur une case pose immédiatement le créneau choisi
  if (activeBrushKey && !ev.target.closest('.shift')?.dataset?.editShift && !ev.target.closest('[data-dup-emp-day]')?.dataset?.dupEmpDay) {
    const brushCell = ev.target.closest('[data-drop-cell]');
    if (brushCell?.dataset?.dropCell) {
      const [empId, d] = brushCell.dataset.dropCell.split('|');
      const added = applyPresetKeyToCell(activeBrushKey, empId, d);
      if (added) await save();
      return;
    }
  }

  const b = ev.target.closest('button');
  if (!b) return;

  if (b.dataset.view) {
    view = b.dataset.view;
    notice = '';
    render();
    return;
  }
  if (b.dataset.planMode) {
    planningMode = b.dataset.planMode;
    render();
    return;
  }
  if (b.dataset.roleFilter) {
    roleFilter = b.dataset.roleFilter;
    render();
    return;
  }
  if (b.dataset.dayOffset !== undefined) {
    selectedDayOffset = Number(b.dataset.dayOffset);
    render();
    return;
  }
  if (b.dataset.monthPick) {
    monthOverride = b.dataset.monthPick;
    render();
    return;
  }
  if (b.dataset.assignOpen) return assignOpenShift(b.dataset.assignOpen);
  if (b.dataset.createGap) {
    const [date, role, start, end] = b.dataset.createGap.split('|');
    return openShiftForm({ date, role, start, end });
  }
  if (b.dataset.deleteOpen) {
    if (await askConfirm('Supprimer ce créneau', 'Ce créneau à pourvoir sera supprimé.', 'Supprimer', true)) {
      state.openShifts = (state.openShifts || []).filter(s => s.id !== b.dataset.deleteOpen);
      await save();
      toast('Créneau supprimé.');
    }
    return;
  }
  if (b.dataset.applyEmpSlots) {
    return applyEmployeeWorkSlotsModal(eById(b.dataset.applyEmpSlots));
  }
  if (b.dataset.dupEmpDay) {
    const [empId, d] = b.dataset.dupEmpDay.split('|');
    return duplicateEmployeeDayModal(empId, d);
  }
  if (b.dataset.copyThisDay) {
    return copyDayModal(b.dataset.copyThisDay);
  }
  if (b.dataset.fillGap) {
    const [d, role, start, end] = b.dataset.fillGap.split('|');
    const bestEmp = state.employees.find(
      e =>
        e.active &&
        e.roles.includes(role) &&
        !checkShift(
          { id: 'cand', employeeId: e.id, date: d, role, start, end, pause: 0 },
          e,
          state.shifts,
          state.absences,
          state.settings
        ).some(isHardIssue)
    );
    const existingDay = bestEmp
      ? state.shifts.filter(x => x.employeeId === bestEmp.id && x.date === d)
      : [];
    const autoPause = defaultShiftBreak(start, end, state.settings, existingDay);
    return shiftForm({ employeeId: bestEmp?.id, date: d, role, start, end, pause: autoPause });
  }
  if (b.dataset.cell) {
    const [employeeId, d] = b.dataset.cell.split('|');
    return shiftForm({ employeeId, date: d });
  }
  if (b.dataset.editShift) {
    return shiftForm(state.shifts.find(s => s.id === b.dataset.editShift));
  }
  if (b.dataset.editEmployee) {
    return employeeForm(state.employees.find(e => e.id === b.dataset.editEmployee));
  }
  if (b.dataset.employeeView) {
    return employeeView(eById(b.dataset.employeeView));
  }

  // Éditions des référentiels dans Restaurant
  if (b.dataset.editOpening) {
    return simpleForm(
      'opening',
      state.settings.opening.find(x => x.id === b.dataset.editOpening)
    );
  }
  if (b.dataset.editReq) {
    return simpleForm(
      'requirement',
      state.requirements.find(x => x.id === b.dataset.editReq)
    );
  }
  if (b.dataset.editClosure) {
    return simpleForm(
      'closure',
      (state.settings.closures || []).find(x => x.id === b.dataset.editClosure)
    );
  }
  if (b.dataset.editAbsence) {
    return simpleForm(
      'absence',
      state.absences.find(x => x.id === b.dataset.editAbsence)
    );
  }

  // Suppressions des référentiels dans Restaurant
  for (const [key, collection] of [
    ['removeClosure', state.settings.closures || []],
    ['removeOpening', state.settings.opening],
    ['removeReq', state.requirements],
    ['removeAbsence', state.absences],
  ]) {
    if (b.dataset[key]) {
      if (await askConfirm('Supprimer cet élément', 'Confirmer la suppression ?', 'Supprimer', true)) {
        const idx = collection.findIndex(x => x.id === b.dataset[key]);
        if (idx !== -1) collection.splice(idx, 1);
        await save();
        toast('Élément supprimé.');
      }
      return;
    }
  }

  if (handleWeekNavigation(b.dataset.action)) return;

  switch (b.dataset.action) {
    case 'undo':
      await undo();
      break;
    case 'redo':
      await redo();
      break;
    case 'dismiss':
      notice = '';
      render();
      break;
    case 'employee':
      employeeForm();
      break;
    case 'monthly':
      monthlyModal();
      break;
    case 'revenue':
      revenueModal();
      break;
    case 'events':
      eventsModal();
      break;
    case 'dashboard12':
      dashboardModal();
      break;
    case 'checklists':
      checklistsModal();
      break;
    case 'checklists-edit':
      checklistsEditModal();
      break;
    case 'logbook':
      logbookModal();
      break;
    case 'tips':
      tipsModal();
      break;
    case 'onboarding-example':
      open('Exemple fictif', '<p>Cet exemple illustre le planning sans ajouter de données à votre établissement.</p><div class="setting-line"><span><strong>Lundi · Salle</strong><small>Besoin : 11 h 30–15 h, une personne</small></span><span class="pill warning">À pourvoir</span></div><div class="setting-line"><span><strong>Camille · Salle</strong><small>11 h 30–15 h, pause à organiser</small></span><span class="pill">Planifié</span></div><p class="footnote">Après affectation, vérifiez les pauses et le repos avant publication.</p>');
      break;
    case 'staffing-advisor':
      staffingAdvisorModal();
      break;
    case 'validate-actuals':
      validateActualsModal();
      break;
    case 'reconcile':
      reconciliationModal();
      break;
    case 'open-shift':
      openShiftForm();
      break;
    case 'shift':
      shiftForm();
      break;
    case 'work-slots':
      workSlotsForm();
      break;
    case 'transfer':
      instanceTransferModal();
      break;
    case 'copy-next-week':
      duplicateToNextWeekModal();
      break;
    case 'password':
      passwordForm();
      break;
    case 'recovery-key':
      await recoveryKeyForm();
      break;
    case 'general':
    case 'payroll':
    case 'roles':
    case 'opening':
    case 'requirement':
    case 'absence':
    case 'closure':
      simpleForm(b.dataset.action);
      break;
    case 'generate':
      await generateAction();
      break;
    case 'publish': {
      if (state.published.includes(week)) {
        state.published = state.published.filter(x => x !== week);
        toast('Semaine repassée en brouillon.');
      } else {
        publicationReview();
        break;
      }
      await save();
      break;
    }
    case 'compare-published': {
      const old = state.publishedSnapshots?.[week];
      if (!old) return toast('Aucune version publiée enregistrée pour cette semaine.', 'warn');
      const now = weekShifts();
      const changes = publicationChanges(old, now).map(({ type, shift: s }) =>
        `${type} : ${eById(s.employeeId)?.name || 'Employé'} (${fmt(s.date)} ${s.start}–${s.end})`);
      open(
        'Écarts depuis la publication',
        changes.length
          ? '<ul class="st-0a78e2">' +
              changes.map(x => '<li>' + esc(x) + '</li>').join('') +
              '</ul>'
          : '<p class="footnote">Aucune modification depuis la dernière publication de cette semaine.</p>'
      );
      break;
    }
    case 'copy-day':
      copyDayModal(week);
      break;
    case 'templates': {
      open(
        'Modèles de semaine type',
        `<form id="template-form">
          ${input('Nom du nouveau modèle', 'name', '', 'text', 'required maxlength="80" placeholder="Ex. Semaine d’été"')}
          <p class="footnote">Enregistre la structure des services de la semaine affichée (${
            weekShifts().length
          } service(s)), hors pointage réalisé.</p>
          <div class="form-actions"><button class="primary">Enregistrer comme modèle</button></div>
        </form>
        <div class="template-list">
          ${(state.templates || [])
            .map(
              t => `
            <div class="setting-line">
              <span><strong>${esc(t.name)}</strong> · ${t.shifts.length} service(s)</span>
              <div class="setting-actions">
                <button type="button" class="secondary small" data-use-template="${
                  t.id
                }">Appliquer</button>
                <button type="button" class="icon" data-delete-template="${
                  t.id
                }" aria-label="Supprimer">×</button>
              </div>
            </div>`
            )
            .join('')}
        </div>`
      );
      $('#template-form').onsubmit = async e2 => {
        e2.preventDefault();
        const f = new FormData(e2.target);
        const items = weekShifts().map(s => ({
          offset: (day(s.date) + 6) % 7,
          employeeId: s.employeeId,
          role: s.role,
          start: s.start,
          end: s.end,
          pause: s.pause,
          pauseStart: s.pauseStart || '',
        }));
        if (!items.length) return toast('Aucun service à enregistrer sur cette semaine.', 'warn');
        (state.templates ??= []).push({ id: id(), name: f.get('name').trim(), shifts: items });
        dialog.close();
        await save();
        toast('Modèle de semaine enregistré.');
      };
      $$('[data-use-template]', modal).forEach(btn => {
        btn.onclick = async () => {
          const t = state.templates.find(x => x.id === btn.dataset.useTemplate);
          state.shifts.push(
            ...t.shifts.map(({ offset, ...s }) => ({ ...s, id: id(), date: addDays(week, offset) }))
          );
          dialog.close();
          await save();
          toast('Modèle appliqué.');
        };
      });
      $$('[data-delete-template]', modal).forEach(btn => {
        btn.onclick = async () => {
          if (
            !(await askConfirm(
              'Supprimer ce modèle',
              'Supprimer définitivement ce modèle de semaine ?',
              'Supprimer',
              true
            ))
          )
            return;
          state.templates = state.templates.filter(t => t.id !== btn.dataset.deleteTemplate);
          dialog.close();
          await save();
          toast('Modèle supprimé.');
        };
      });
      break;
    }
    case 'copy': {
      const old = addDays(week, -7);
      const source = state.shifts.filter(s => s.date >= old && s.date < week);
      if (!source.length) return toast('Aucun service sur la semaine précédente.', 'warn');
      state.shifts.push(
        ...source.map(s => ({
          id: id(),
          employeeId: s.employeeId,
          date: addDays(s.date, 7),
          role: s.role,
          start: s.start,
          end: s.end,
          pause: s.pause,
          pauseStart: s.pauseStart || '',
        }))
      );
      await save();
      toast(`${source.length} service(s) copié(s) depuis la semaine précédente.`);
      break;
    }
    case 'print':
      await exportPdf(`planning-${week}.pdf`);
      break;
    case 'csv':
      csvWeek();
      break;
    case 'history':
      open(
        'Historique des modifications',
        (state.history || [])
          .slice(-100)
          .reverse()
          .map(
            x =>
              `<div class="setting-line"><span><strong>${esc(x.type)}</strong> · ${
                x.employeeId ? name(eById(x.employeeId)) : esc(x.note || '')
              } · ${esc(x.date)}</span><small>${esc(
                new Date(x.at).toLocaleString('fr-FR')
              )}</small></div>`
          )
          .join('') || '<p class="footnote">Aucune modification enregistrée.</p>'
      );
      break;
    case 'toggle-palette':
      slotPaletteHidden = !slotPaletteHidden;
      if (slotPaletteHidden) activeBrushKey = '';
      writePref('resto.slotPaletteHidden', slotPaletteHidden ? '1' : '0');
      render();
      break;
    case 'toggle-sidebar':
      sidebarPref = sidebarCollapsed() ? '0' : '1';
      writePref('resto.sidebarCollapsed', sidebarPref);
      render();
      break;
    case 'update-later':
      updateDismissed = true;
      render();
      break;
    case 'update-check':
      toast('Recherche de mise à jour…');
      startUpdateCheck(true);
      break;
    case 'update-install': {
      if (!updateInfo || updateInfo.status !== 'available' || updateBusy) break;
      if (saveStatus !== 'saved') {
        toast('Enregistrement en cours, réessayez dans un instant.', 'warn');
        break;
      }
      const ok = await askConfirm(
        'Installer la mise à jour',
        isWebEdition()
          ? `La version ${updateInfo.version} est prête.\nRestoPlanning va se recharger sur la nouvelle version ; vos données restent sur cet ordinateur.`
          : `La version ${updateInfo.version} va être téléchargée et vérifiée.\nUne copie de vos données chiffrées est créée, puis RestoPlanning se ferme et redémarre sur la nouvelle version.`,
        'Installer'
      );
      if (!ok) break;
      updateBusy = 'Téléchargement…';
      render();
      try {
        await updatesApi().install();
        updateBusy = 'Redémarrage…';
        render();
      } catch (err) {
        updateBusy = '';
        const msg = String(err?.message || 'Mise à jour impossible.').replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          ''
        );
        if (/déjà à jour/.test(msg)) updateInfo = { ...updateInfo, status: 'uptodate' };
        render();
        toast(msg, /déjà à jour/.test(msg) ? 'info' : 'warn');
      }
      break;
    }
    case 'backup': {
      const nowIso = new Date().toISOString();
      state.settings.lastBackupAt = nowIso;
      if (STATIC_MODE) {
        const encrypted = await api('backup');
        state.settings.lastBackupAt = encrypted.lastBackupAt || nowIso;
        savedState = structuredClone(state);
        download(
          `restoplanning-${nowIso.slice(0, 10)}.resto`,
          JSON.stringify(encrypted),
          'application/json'
        );
      } else {
        await save({ recordUndo: false });
        download(
          `restoplanning-${nowIso.slice(0, 10)}.json`,
          JSON.stringify(state, null, 2),
          'application/json'
        );
      }
      render();
      toast('Sauvegarde téléchargée.');
      break;
    }
    case 'logout':
      await api('logout', 'POST', {});
      location.reload();
      break;
  }
});

// Double-clic sur la frise journalière pour ajouter un service
app.addEventListener('dblclick', ev => {
  const track = ev.target.closest('[data-add-gantt]');
  if (!track || ev.target.closest('[data-edit-shift]')) return;
  const [employeeId, d] = track.dataset.addGantt.split('|');
  shiftForm({ employeeId, date: d });
});

// Glisser-déposer (Drag & Drop) des créneaux prédéfinis et des services sur la grille
app.addEventListener('dragstart', ev => {
  const presetBtn = ev.target.closest('[data-slot-key]');
  if (presetBtn) {
    draggedPresetKey = presetBtn.dataset.slotKey;
    draggedShiftId = null;
    ev.dataTransfer.effectAllowed = 'copy';
    ev.dataTransfer.setData('text/plain', draggedPresetKey);
    return;
  }
  const card = ev.target.closest('[data-shift-drag]');
  if (!card) return;
  draggedShiftId = card.dataset.shiftDrag;
  draggedPresetKey = null;
  card.classList.add('dragging');
  ev.dataTransfer.effectAllowed = 'copyMove';
  ev.dataTransfer.setData('text/plain', draggedShiftId);
});

app.addEventListener('dragend', ev => {
  draggedShiftId = null;
  draggedPresetKey = null;
  ev.target.closest('.shift')?.classList.remove('dragging');
  $$('.drop-target', app).forEach(td => td.classList.remove('drop-target'));
});

app.addEventListener('dragover', ev => {
  const cell = ev.target.closest('[data-drop-cell]');
  if (!cell || (!draggedShiftId && !draggedPresetKey)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect =
    draggedPresetKey || ev.altKey || ev.ctrlKey ? 'copy' : 'move';
  cell.classList.add('drop-target');
});

app.addEventListener('dragleave', ev => {
  const cell = ev.target.closest('[data-drop-cell]');
  if (cell && !cell.contains(ev.relatedTarget)) {
    cell.classList.remove('drop-target');
  }
});

app.addEventListener('drop', async ev => {
  const cell = ev.target.closest('[data-drop-cell]');
  if (!cell || (!draggedShiftId && !draggedPresetKey)) return;
  ev.preventDefault();
  cell.classList.remove('drop-target');
  const [targetEmpId, targetDate] = cell.dataset.dropCell.split('|');

  if (draggedPresetKey) {
    const key = draggedPresetKey;
    draggedPresetKey = null;
    const count = applyPresetKeyToCell(key, targetEmpId, targetDate);
    if (count) await save();
    return;
  }

  const original = state.shifts.find(s => s.id === draggedShiftId);
  draggedShiftId = null;
  if (!original) return;

  const isDuplicate = ev.altKey || ev.ctrlKey;
  if (!isDuplicate && original.employeeId === targetEmpId && original.date === targetDate) return;

  const moved = {
    ...original,
    id: isDuplicate ? id() : original.id,
    employeeId: targetEmpId,
    date: targetDate,
    ...(isDuplicate
      ? { actualStart: '', actualEnd: '', actualPause: 0, actualReason: '', actualVerified: false }
      : {}),
  };

  state.shifts = isDuplicate
    ? [...state.shifts, moved]
    : state.shifts.map(s => (s.id === original.id ? moved : s));
  await save();
});

// Événements dans la modale principale (inclut la navigation de semaine de employeeView !)
dialog.addEventListener('click', async ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-close')) {
    activeEmployeeModalId = '';
    dialog.close();
    return;
  }
  if (handleWeekNavigation(b.dataset.action)) return;
  if (b.dataset.action === 'print-individual') {
    const emp = eById(activeEmployeeModalId);
    await exportPdf(`planning-${emp?.name || 'employe'}-${week}.pdf`);
  }
  if (b.dataset.action === 'gdpr-export') {
    const emp = eById(activeEmployeeModalId);
    if (!emp) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      restaurant: state.settings.name,
      employee: emp,
      shifts: state.shifts.filter(x => x.employeeId === emp.id),
      absences: state.absences.filter(x => x.employeeId === emp.id),
      checklistsSigned: Object.entries(state.checklistLogs || {}).filter(([, v]) => v.by === emp.id).map(([k]) => k),
    };
    const safe = emp.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'salarie';
    download(`donnees-${safe}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast('Données du salarié exportées (fichier en clair : à remettre en main propre).');
  }
  if (b.dataset.action === 'gdpr-delete') {
    const emp = eById(activeEmployeeModalId);
    if (!emp) return;
    dialog.close();
    if (
      !(await askConfirm(
        'Supprimer définitivement',
        `${emp.name}, ses services et ses absences seront effacés de cet ordinateur (les sauvegardes déjà faites ne changent pas). Les éléments de paie doivent souvent être conservés plusieurs années : exportez-les avant si nécessaire.`,
        'Supprimer',
        true
      ))
    )
      return;
    state.employees = state.employees.filter(x => x.id !== emp.id);
    state.shifts = state.shifts.filter(x => x.employeeId !== emp.id);
    state.absences = state.absences.filter(x => x.employeeId !== emp.id);
    if (await save()) toast('Salarié et données associées supprimés.');
  }
  if (b.dataset.action === 'ics-individual') {
    const emp = eById(activeEmployeeModalId);
    if (!emp) return;
    const until = addDays(week, 56);
    const own = state.shifts.filter(x => x.employeeId === emp.id && x.date >= week && x.date < until);
    if (!own.length) return toast('Aucun service sur les 8 prochaines semaines.', 'warn');
    const safe = emp.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'salarie';
    download(`planning-${safe}-${week}.ics`, buildIcs({ employee: emp, shifts: own, restaurant: state.settings.name }), 'text/calendar;charset=utf-8');
    toast(`${own.length} service(s) exporté(s) : envoyez le fichier au salarié, il l’ouvre sur son téléphone.`);
  }
});

dialog.addEventListener('close', () => {
  activeEmployeeModalId = '';
});

// Verrouillage automatique après inactivité (Restaurant → Paramètres ; 0 = désactivé).
let idleTimer = null;
function armAutoLock() {
  clearTimeout(idleTimer);
  idleTimer = null;
  const minutesIdle = Number(state?.settings?.autoLockMinutes ?? 10);
  if (!state || !(minutesIdle > 0)) return;
  idleTimer = setTimeout(lockAfterIdle, minutesIdle * 60000);
  idleTimer?.unref?.(); // sans effet dans le navigateur ; ne retient pas Node pendant les tests
}
async function lockAfterIdle() {
  if (!state) return;
  if (saveStatus === 'saving') {
    idleTimer = setTimeout(lockAfterIdle, 5000);
    idleTimer?.unref?.();
    return;
  }
  try {
    await api('logout', 'POST', {});
  } finally {
    location.reload();
  }
}
for (const evName of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  document.addEventListener(evName, armAutoLock, { passive: true, capture: true });
}

// Raccourcis clavier globaux (Annuler / Rétablir)
document.addEventListener('keydown', ev => {
  if (!state || dialog.open || confirmDialog.open) return;
  if (ev.key === 'Escape' && activeBrushKey) {
    activeBrushKey = '';
    render();
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) redo();
    else undo();
  } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'y') {
    ev.preventDefault();
    redo();
  }
});

function askBackupPassword() {
  return new Promise(resolve => {
    let answered = false;
    open(
      'Restaurer une sauvegarde chiffrée',
      `<form id="backup-password-form">
        ${input(
          'Mot de passe utilisé lors de cette sauvegarde',
          'password',
          '',
          'password',
          'required minlength="10" maxlength="256" autocomplete="off"'
        )}
        <p class="footnote">La restauration remplace l’ensemble des données actuelles. Faites d’abord une sauvegarde si nécessaire.</p>
        <div class="form-actions">
          <button type="button" class="secondary" data-close>Annuler</button>
          <button class="primary">Déchiffrer et restaurer</button>
        </div>
      </form>`
    );
    dialog.addEventListener(
      'close',
      () => {
        if (!answered) resolve(null);
      },
      { once: true }
    );
    $('#backup-password-form').onsubmit = ev => {
      ev.preventDefault();
      answered = true;
      const password = new FormData(ev.target).get('password');
      dialog.close();
      resolve(password);
    };
  });
}

app.addEventListener('change', async ev => {
  if (ev.target.id !== 'restore' || !ev.target.files[0]) return;
  try {
    const x = JSON.parse(await ev.target.files[0].text());
    if (x.restoTransfer === 1) {
      let code = '';
      if (x.encrypted) {
        code = await askBackupPassword();
        if (code === null) return;
      }
      const incoming = await unpackTransferPayload(x, code);
      if (!(await askConfirm('Vérifier l’import', `Le fichier contient ${incoming.employees.length} salarié(s), ${incoming.shifts.length} service(s) et ${incoming.absences.length} absence(s). Les services existants seront conservés ; vérifiez les doublons et homonymes. Faites une sauvegarde avant de continuer.`, 'Importer'))) return;
      state = mergeInstanceState(state, incoming, { replaceDates: false });
      await save();
      toast('Données de l’autre instance fusionnées avec succès.');
      return;
    }
    if (STATIC_MODE && x.version === 1 && x.cipher) {
      const password = await askBackupPassword();
      if (password === null) return;
      if (
        !(await askConfirm(
          'Remplacer les données actuelles',
          'Toutes les données courantes seront remplacées par cette sauvegarde chiffrée. Continuer ?',
          'Restaurer',
          true
        ))
      )
        return;
      await api('restore', 'POST', { backup: x, password });
      state = await api('state');
      savedState = structuredClone(state);
      undoStack.length = 0;
      redoStack.length = 0;
      notice = 'Sauvegarde chiffrée restaurée avec succès.';
      render();
      return;
    }
    if (
      !x.settings ||
      !['roles', 'employees', 'shifts', 'absences', 'requirements', 'published'].every(k =>
        Array.isArray(x[k])
      )
    ) {
      throw new Error('Format de sauvegarde invalide.');
    }
    if (
      await askConfirm(
        'Importer une ancienne sauvegarde JSON',
        'Cette sauvegarde JSON n’est pas chiffrée. Remplacer toutes les données actuelles et les chiffrer dans votre espace ?',
        'Importer et remplacer',
        true
      )
    ) {
      state = x;
      await save();
      notice = 'Ancienne sauvegarde importée et chiffrée.';
      render();
    }
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    if (ev.target) ev.target.value = '';
  }
});

function renderDemoExpiredScreen(msg = DEMO_CONTACT_MESSAGE) {
  state = null;
  savedState = null;
  if (dialog.open) dialog.close();
  if (confirmDialog.open) confirmDialog.close();
  app.innerHTML = `
    <div class="login st-6afcad">
      <div class="login-brand">R</div>
      <div class="eyebrow">VERSION DÉMO EXPIRÉE</div>
      <h1>Période d’essai terminée<span class="accent">.</span></h1>
      <p>Cette version de démonstration était valable jusqu’au <strong>1er janvier 2027</strong> et ne peut désormais plus être utilisée.</p>
      <div class="demo-expired-box" role="alert">
        ${esc(msg)}
      </div>
      ${window.restoDesktop?.exportExpiredVault ? '<p>Vous pouvez récupérer le coffre chiffré. Le mot de passe initial sera nécessaire pour le restaurer.</p><button type="button" class="secondary" id="recover-expired-vault">Récupérer mes données chiffrées</button>' : ''}
      <div class="brand-credit">${esc(COPYRIGHT_SIGNATURE)}</div>
    </div>`;
  const recover = $('#recover-expired-vault', app);
  if (recover && window.restoDesktop?.exportExpiredVault) recover.onclick = async () => {
    try {
      const result = await window.restoDesktop.exportExpiredVault();
      if (result.saved) toast('Coffre chiffré exporté. Conservez votre mot de passe.');
    } catch (error) {
      toast(`Récupération impossible : ${error.message}`, 'error');
    }
  };
}

async function start() {
  try {
    const status = await api('status');
    edition = {
      demo: Boolean(status.demo),
      demoExpired: Boolean(status.demoExpired),
      demoExpiresIso: status.demoExpiresIso || '2027-01-01T00:00:00',
      contactMessage: status.contactMessage || DEMO_CONTACT_MESSAGE,
      copyright: status.copyright || COPYRIGHT_SIGNATURE,
    };

    if (edition.demo && !demoTimer) {
      demoTimer = setInterval(async () => {
        try {
          const st = await api('status');
          if (st.demoExpired) {
            clearInterval(demoTimer);
            demoTimer = null;
            renderDemoExpiredScreen(st.contactMessage);
          }
        } catch (err) {
          renderDemoExpiredScreen(err.message || DEMO_CONTACT_MESSAGE);
        }
      }, 30000);
    }

    if (edition.demoExpired) {
      renderDemoExpiredScreen(edition.contactMessage);
      return;
    }

    if (!status.logged) {
      app.innerHTML = `
        <div class="login">
          <div class="login-brand">R</div>
          <div class="eyebrow">${
            edition.demo
              ? 'VERSION DÉMO (VALABLE JUSQU’AU 01/01/2027)'
              : 'BIENVENUE SUR RESTOPLANNING'
          }</div>
          <h1>${status.initialized ? 'Bon retour parmi nous.' : 'Votre restaurant, mieux organisé.'}</h1>
          <p>${
            status.initialized
              ? 'Déverrouillez votre espace responsable local.'
              : STATIC_MODE
              ? 'Créez un mot de passe d’au moins 10 caractères pour chiffrer vos données sur cet ordinateur. Sans ce mot de passe, elles ne pourront pas être récupérées.'
              : 'Créez le mot de passe de votre espace responsable sur cet ordinateur.'
          }</p>
          <form id="login">
            ${input(
              'Mot de passe (10 caractères minimum)',
              'password',
              '',
              'password',
              'required minlength="10" maxlength="256" autocomplete="current-password"'
            )}
            ${
              !status.initialized
                ? input(
                    'Confirmer le mot de passe',
                    'confirm',
                    '',
                    'password',
                    'required minlength="10" maxlength="256" autocomplete="new-password"'
                  )
                : ''
            }
            <button class="primary">${
              status.initialized ? 'Déverrouiller mon espace' : 'Créer mon espace chiffré'
            }</button>
            <p id="login-error" role="alert"></p>
          </form>
          ${
            status.initialized && status.hasRecovery
              ? '<button type="button" class="text-button" id="forgot-password">Mot de passe oublié ? Utiliser la clé de secours</button>'
              : ''
          }
          <div class="brand-credit">${esc(COPYRIGHT_SIGNATURE)}</div>
        </div>`;
      const forgot = $('#forgot-password');
      if (forgot) {
        forgot.onclick = () => {
          $('#login').outerHTML = `<form id="recover">
            ${input('Clé de secours', 'code', '', 'text', 'required autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"')}
            ${input('Nouveau mot de passe (10 caractères minimum)', 'newPassword', '', 'password', 'required minlength="10" maxlength="256" autocomplete="new-password"')}
            ${input('Confirmer le nouveau mot de passe', 'confirm', '', 'password', 'required minlength="10" maxlength="256" autocomplete="new-password"')}
            <button class="primary">Choisir ce nouveau mot de passe</button>
            <p id="login-error" role="alert"></p>
          </form>`;
          forgot.remove();
          $('#recover').onsubmit = async ev => {
            ev.preventDefault();
            const f = new FormData(ev.target);
            if (f.get('newPassword') !== f.get('confirm')) {
              $('#login-error').textContent = 'Les deux mots de passe ne correspondent pas.';
              return;
            }
            try {
              await api('recover', 'POST', { code: f.get('code'), newPassword: f.get('newPassword') });
              await start();
              toast('Nouveau mot de passe enregistré. La clé de secours reste valable.');
            } catch (e) {
              $('#login-error').textContent = e.message;
            }
          };
        };
      }
      $('#login').onsubmit = async ev => {
        ev.preventDefault();
        const f = new FormData(ev.target);
        if (!status.initialized && f.get('password') !== f.get('confirm')) {
          $('#login-error').textContent = 'Les deux mots de passe ne correspondent pas.';
          return;
        }
        try {
          await api('login', 'POST', { password: f.get('password') });
          await start();
        } catch (e) {
          $('#login-error').textContent = e.message;
        }
      };
      return;
    }
    state = await api('state');
    savedState = structuredClone(state);
    render();
  } catch (e) {
    if (String(e.message || '').includes('access-ia.pro')) {
      renderDemoExpiredScreen(e.message);
      return;
    }
    app.innerHTML = `<div class="login"><h1>Ouverture impossible</h1><p>${esc(
      e.message
    )}</p><div class="brand-credit">${esc(COPYRIGHT_SIGNATURE)}</div></div>`;
  }
}

bindModules({
  get $() { return $; },
  get activeMonthStr() { return activeMonthStr; },
  get dateStr() { return dateStr; },
  get days() { return days; },
  get dialog() { return dialog; },
  get download() { return download; },
  get eById() { return eById; },
  get encodeCsv() { return encodeCsv; },
  get esc() { return esc; },
  get euros() { return euros; },
  get fmt() { return fmt; },
  get hours() { return hours; },
  get id() { return id; },
  get input() { return input; },
  get modal() { return modal; },
  get monthShortLabel() { return monthShortLabel; },
  get name() { return name; },
  get open() { return open; },
  get opt() { return opt; },
  get save() { return save; },
  get select() { return select; },
  get state() { return state; },
  get toast() { return toast; },
  get week() { return week; },
});

start();
