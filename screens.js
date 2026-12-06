// Écrans finance (coût, CA, paie) et opérations du quotidien, extraits d'app.js.
// Les états et outils de l'application arrivent par bindModules() (accès paresseux).
import { checklistProgress, distributeTips, hrReminders, isTemperatureItem } from './annexes.js';
import { addDays, day, duration, hasLaborCost, laborCost, minutes, monthBounds, monthHoursSummary, periodLaborRatio, periodMinutes } from './core.js';
import { payrollBreakdown, payrollSettings } from './payroll.js';

let ctx = null;
export function bindModules(deps) {
  ctx = deps;
}

export function renderCostRow(visibleEmployees, weekStartDate, monthStr) {
  const wEnd = addDays(weekStartDate, 7);
  const shiftCost = s => laborCost(duration(s.start, s.end, s.pause), ctx.eById(s.employeeId), ctx.state.settings);
  const ids = new Set(visibleEmployees.map(e => e.id));
  const dayCosts = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStartDate, i);
    return ctx.state.shifts.filter(s => ids.has(s.employeeId) && s.date === d).reduce((a, s) => a + shiftCost(s), 0);
  });
  const weekCost = ctx.state.shifts
    .filter(s => ids.has(s.employeeId) && s.date >= weekStartDate && s.date < wEnd)
    .reduce((a, s) => a + shiftCost(s), 0);
  const monthCost = visibleEmployees.reduce(
    (a, e) => a + laborCost(monthHoursSummary(ctx.state.shifts, e.id, monthStr).effectiveMinutes, e, ctx.state.settings),
    0
  );
  const missing = visibleEmployees.filter(e => !(Number(e.hourlyRate) > 0)).length;
  const charges = Number(ctx.state.settings.employerChargesPercent) || 0;
  const title = `Coût estimé : taux horaire brut${charges ? ` + ${charges} % de charges` : ' (charges non renseignées)'}. Hors primes, majorations et avantages en nature.${missing ? ` ${missing} salarié(s) sans taux horaire ne sont pas comptés.` : ''}`;
  return `<tr class="cost-row" title="${ctx.esc(title)}">
    <th>Coût estimé${missing ? ` <small>(${missing} sans taux)</small>` : ''}</th>
    ${dayCosts.map(c => `<td>${c ? ctx.euros(c) : '—'}</td>`).join('')}
    <td>${ctx.euros(weekCost)}</td>
    <td class="month-col">${ctx.euros(monthCost)}</td>
  </tr>`;
}

export function renderRatioRow(weekStartDate, monthStr) {
  const target = Number(ctx.state.settings.laborRatioTarget) || 0;
  const cell = (r, extra = '') => {
    if (!r || r.ratio === null) return `<td class="${extra}">—</td>`;
    const over = target > 0 && r.ratio > target;
    return `<td class="${extra} ${over ? 'over' : ''}" title="CA ${ctx.esc(ctx.euros(r.revenue))} · coût ${ctx.esc(ctx.euros(r.cost))}${over ? ` · au-dessus de l’objectif (${target} %)` : ''}">${r.ratio.toFixed(1).replace('.', ',')} %${over ? ' ▲' : ''}</td>`;
  };
  const [mFrom, mTo] = monthBounds(monthStr);
  const title = `Masse salariale estimée de tout l’établissement (réalisé s’il est pointé, sinon prévu) divisée par le CA HT (réel s’il est saisi, sinon prévu). Seuls les jours avec un CA sont comptés.${target ? ` Objectif : ${target} %.` : ''}`;
  return `<tr class="cost-row ratio-row" title="${ctx.esc(title)}">
    <th>Ratio MS/CA <button type="button" class="text-button" data-action="revenue" aria-label="Saisir le chiffre d’affaires" title="Saisir le chiffre d’affaires">✎</button></th>
    ${Array.from({ length: 7 }, (_, i) => {
      const d = addDays(weekStartDate, i);
      return cell(periodLaborRatio(ctx.state, d, addDays(d, 1)));
    }).join('')}
    ${cell(periodLaborRatio(ctx.state, weekStartDate, addDays(weekStartDate, 7)))}
    ${cell(periodLaborRatio(ctx.state, mFrom, mTo), 'month-col')}
  </tr>`;
}

export function revenueModal() {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(ctx.week, i));
  const rev = ctx.state.revenue || {};
  const val = v => (Number(v) > 0 ? Number(v) : '');
  const prod = Number(ctx.state.settings.productivityTarget) || 0;
  const plannedOn = d => ctx.state.shifts.filter(x => x.date === d).reduce((a, x) => a + duration(x.start, x.end, x.pause), 0);
  ctx.open(
    'Chiffre d’affaires & ratio masse salariale',
    `<form id="revenue-form">
      <p class="footnote">Saisissez le CA HT prévu de chaque jour puis, la journée passée, le CA réel. Le ratio compare la masse salariale estimée (réalisé s’il est pointé, sinon prévu) au CA (réel s’il est saisi, sinon prévu).</p>
      <table class="report-table revenue-table">
        <thead><tr><th>Jour</th><th>CA prévu (€ HT)</th><th>CA réel (€ HT)</th>${prod ? '<th>Heures planifiées / conseillées</th>' : ''}</tr></thead>
        <tbody>
          ${dates
            .map(
              d => `<tr>
            <td><strong>${ctx.esc(ctx.days[day(d)])}</strong> <small>${ctx.esc(ctx.fmt(d))}</small></td>
            <td><input name="f-${d}" type="number" min="0" step="1" inputmode="decimal" value="${ctx.esc(val(rev[d]?.forecast))}" aria-label="CA prévu du ${ctx.esc(ctx.fmt(d))}"></td>
            <td><input name="a-${d}" type="number" min="0" step="1" inputmode="decimal" value="${ctx.esc(val(rev[d]?.actual))}" aria-label="CA réel du ${ctx.esc(ctx.fmt(d))}"></td>
            ${prod ? `<td>${ctx.hours(plannedOn(d))} / ${Number(rev[d]?.forecast) > 0 ? ctx.hours(Math.round((Number(rev[d].forecast) / prod) * 60)) : '—'}</td>` : ''}
          </tr>`
            )
            .join('')}
        </tbody>
      </table>
      <div class="form-grid">
        ${ctx.input('Objectif ratio masse salariale / CA (%, 0 = sans alerte)', 'target', ctx.state.settings.laborRatioTarget ?? 0, 'number', 'min="0" max="100" step="0.5" required')}
        ${ctx.input('Productivité cible (€ HT de CA par heure travaillée, facultatif)', 'productivity', ctx.state.settings.productivityTarget ?? '', 'number', 'min="0" max="10000" step="1"')}
      </div>
      ${hasLaborCost(ctx.state.employees) ? '' : '<p class="footnote">Renseignez le taux horaire des salariés (fiche employé) pour calculer le ratio.</p>'}
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );
  const form = ctx.$('#revenue-form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const num = v => (v === null || v === '' ? null : Number(v));
    const next = { ...(ctx.state.revenue || {}) };
    for (const d of dates) {
      const forecast = num(f.get(`f-${d}`));
      const actual = num(f.get(`a-${d}`));
      if ([forecast, actual].some(v => v !== null && (!Number.isFinite(v) || v < 0))) {
        return ctx.toast('Le chiffre d’affaires doit être un montant positif.', 'error');
      }
      if (!forecast && !actual) delete next[d];
      else next[d] = { forecast: forecast || null, actual: actual || null };
    }
    const target = Number(f.get('target'));
    ctx.state.revenue = next;
    ctx.state.settings.laborRatioTarget = Number.isFinite(target) ? Math.min(100, Math.max(0, target)) : 0;
    const productivity = Number(f.get('productivity'));
    ctx.state.settings.productivityTarget = productivity > 0 ? productivity : null;
    ctx.dialog.close();
    await ctx.save();
    ctx.toast('Chiffre d’affaires enregistré.');
  };
}

export function renderPayrollPanel() {
  const p = payrollSettings(ctx.state.settings);
  const [t1, t2] = p.overtimeThresholds;
  return `<section class="panel">
    <div class="panel-title">
      <div><div class="eyebrow">PAIE (INDICATIF)</div><h2>Majorations et congés</h2></div>
      <button type="button" class="text-button" data-action="payroll">Modifier</button>
    </div>
    <div class="setting-line"><span>Heures supplémentaires</span><strong>${p.legalWeeklyHours}→${t1} h : +${p.overtimeRates[0]} % · ${t1}→${t2} h : +${p.overtimeRates[1]} % · au-delà : +${p.overtimeRates[2]} %</strong></div>
    <div class="setting-line"><span>Heures complémentaires (temps partiel)</span><strong>≤ 10 % du contrat : +${p.complementaryRates[0]} % · au-delà : +${p.complementaryRates[1]} %</strong></div>
    <div class="setting-line"><span>Plage de nuit</span><strong>${ctx.esc(p.nightStart)} – ${ctx.esc(p.nightEnd)}</strong></div>
    <div class="setting-line"><span>Décompte des congés payés</span><strong>${p.cpMode === 'ouvres' ? 'jours ouvrés (2,08 / mois)' : 'jours ouvrables (2,5 / mois)'}</strong></div>
    <p class="footnote">Valeurs à faire confirmer par votre cabinet de paie (convention HCR, accords d’entreprise).</p>
  </section>`;
}

export function renderDailyOpsPanel(todayStr) {
  const reminders = hrReminders(ctx.state.employees, todayStr, 30);
  const lists = ctx.state.settings.checklists || [];
  const prog = lists.map(t => ({ t, p: checklistProgress(t, ctx.state.checklistLogs?.[`${todayStr}|${t.id}`]) }));
  const notes = (ctx.state.logbook || []).slice(-3).reverse();
  return `<div class="dashboard-grid">
    <section class="panel">
      <div class="panel-title">
        <div><div class="eyebrow">AU QUOTIDIEN</div><h2>Listes du jour et cahier de liaison</h2></div>
        <button type="button" class="text-button" data-action="checklists">Ouvrir →</button>
      </div>
      ${prog
        .map(
          ({ t, p }) => `<div class="setting-line"><span>${ctx.esc(t.name)}</span><strong class="${p.complete ? 'ok-text' : ''}">${p.done} / ${p.total}${p.complete ? ' ✓' : ''}</strong></div>`
        )
        .join('')}
      <div class="setting-line"><span>Cahier de liaison${notes.length ? ` · dernière note : ${ctx.esc(notes[0].text.slice(0, 60))}${notes[0].text.length > 60 ? '…' : ''}` : ''}</span><button type="button" class="text-button" data-action="logbook">Ouvrir</button></div>
    </section>
    <section class="panel">
      <div class="panel-title"><div><div class="eyebrow">RESSOURCES HUMAINES</div><h2>Échéances à 30 jours</h2></div></div>
      ${
        reminders.length
          ? reminders
              .map(
                r => `<div class="setting-line"><span><strong>${ctx.name(ctx.eById(r.employeeId))}</strong><small>${ctx.esc(r.label)}</small></span><strong class="${r.overdue ? 'over-text' : ''}">${r.overdue ? 'Dépassée · ' : ''}${ctx.esc(ctx.fmt(r.date))}</strong></div>`
              )
              .join('')
          : '<p class="footnote">Aucune échéance (fin d’essai, fin de contrat, visite médicale, formation) dans les 30 jours. Les dates se saisissent dans la fiche de chaque salarié.</p>'
      }
    </section>
  </div>`;
}

export function checklistsModal(date = ctx.dateStr(new Date())) {
  const lists = ctx.state.settings.checklists || [];
  const active = ctx.state.employees.filter(e => e.active);
  ctx.open(
    'Listes de contrôle et relevés HACCP',
    `<form id="checklists-form">
      <div class="form-grid">${ctx.input('Date', 'date', date, 'date', 'required')}</div>
      ${lists
        .map(t => {
          const log = ctx.state.checklistLogs?.[`${date}|${t.id}`] || {};
          return `<fieldset class="checklist">
          <legend>${ctx.esc(t.name)}</legend>
          ${t.items
            .map(
              (item, i) => `<label class="checkline"><input type="checkbox" name="done-${ctx.esc(t.id)}" value="${i}" ${log.done?.includes(i) ? 'checked' : ''}> ${ctx.esc(item)}${
                isTemperatureItem(item)
                  ? ` <input class="temp-input" type="number" step="0.1" min="-40" max="100" name="temp-${ctx.esc(t.id)}-${i}" value="${ctx.esc(log.values?.[i] ?? '')}" aria-label="${ctx.esc(item)}">`
                  : ''
              }</label>`
            )
            .join('')}
          <div class="form-grid">
            ${ctx.select('Responsable', `by-${t.id}`, ctx.opt('', '—', !log.by) + active.map(e => ctx.opt(e.id, e.name, e.id === log.by)).join(''))}
            ${ctx.input('Remarque / action corrective', `note-${t.id}`, log.note || '', 'text', 'maxlength="200"')}
          </div>
          ${log.at ? `<p class="footnote">Enregistré le ${ctx.esc(new Date(log.at).toLocaleString('fr-FR'))}</p>` : ''}
        </fieldset>`;
        })
        .join('')}
      <div class="form-actions">
        <button type="button" class="text-button" data-action="checklists-edit">Modifier les listes</button>
        <button type="button" class="secondary" data-close>Fermer</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );
  const form = ctx.$('#checklists-form');
  form.elements.date.onchange = () => checklistsModal(form.elements.date.value || date);
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const d = f.get('date');
    const logs = { ...(ctx.state.checklistLogs || {}) };
    for (const t of lists) {
      const done = f.getAll(`done-${t.id}`).map(Number);
      const values = {};
      t.items.forEach((item, i) => {
        const v = f.get(`temp-${t.id}-${i}`);
        if (isTemperatureItem(item) && v !== null && v !== '') values[i] = Number(v);
      });
      const by = f.get(`by-${t.id}`) || '';
      const note = String(f.get(`note-${t.id}`) || '').trim();
      if (!done.length && !Object.keys(values).length && !note && !by) continue;
      logs[`${d}|${t.id}`] = { done, values, by, note, at: new Date().toISOString() };
    }
    ctx.state.checklistLogs = logs;
    ctx.dialog.close();
    if (await ctx.save()) ctx.toast('Listes du jour enregistrées.');
  };
}

export function checklistsEditModal() {
  const lists = ctx.state.settings.checklists || [];
  ctx.open(
    'Modifier les listes de contrôle',
    `<form id="checklists-edit-form">
      <p class="footnote">Un point par ligne. Terminez un point par « (°C) » pour saisir une température.</p>
      ${lists
        .map(
          t => `<label>${ctx.esc(t.name)}<textarea name="items-${ctx.esc(t.id)}" rows="6">${ctx.esc(t.items.join('\n'))}</textarea></label>`
        )
        .join('')}
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Annuler</button>
        <button class="primary">Enregistrer</button>
      </div>
    </form>`
  );
  ctx.$('#checklists-edit-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    ctx.state.settings.checklists = lists.map(t => ({
      ...t,
      items: String(f.get(`items-${t.id}`) || '')
        .split('\n')
        .map(x => x.trim())
        .filter(Boolean)
        .slice(0, 40),
    }));
    ctx.dialog.close();
    if (await ctx.save()) ctx.toast('Listes mises à jour.');
  };
}

export function logbookModal() {
  const notes = (ctx.state.logbook || []).slice(-50).reverse();
  ctx.open(
    'Cahier de liaison',
    `<form id="logbook-form">
      <div class="form-grid">
        ${ctx.select('Auteur', 'author', ctx.opt('', 'Responsable', true) + ctx.state.employees.filter(e => e.active).map(e => ctx.opt(e.id, e.name)).join(''))}
      </div>
      <label>Message (pas de donnée de santé ni d’information sensible)<textarea name="text" rows="3" maxlength="1000" required></textarea></label>
      <div class="form-actions"><button type="button" class="secondary" data-close>Fermer</button><button class="primary">Ajouter</button></div>
    </form>
    ${
      notes.length
        ? notes
            .map(
              n => `<div class="setting-line logbook-line"><span><strong>${n.author ? ctx.name(ctx.eById(n.author)) : 'Responsable'}</strong><small>${ctx.esc(new Date(n.at).toLocaleString('fr-FR'))}</small><span class="logbook-text">${ctx.esc(n.text)}</span></span></div>`
            )
            .join('')
        : '<p class="footnote">Aucune note pour l’instant.</p>'
    }`
  );
  ctx.$('#logbook-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const text = String(f.get('text') || '').trim();
    if (!text) return;
    ctx.state.logbook = [...(ctx.state.logbook || []), { id: ctx.id(), at: new Date().toISOString(), author: f.get('author') || '', text }].slice(-500);
    if (await ctx.save()) logbookModal();
  };
}

export function tipsModal() {
  const [mFrom, mTo] = monthBounds(ctx.activeMonthStr());
  ctx.open(
    'Répartition des pourboires',
    `<form id="tips-form">
      <p class="footnote">Répartition au prorata des heures travaillées sur la période (réalisé s’il est saisi, sinon prévu). Les règles de répartition de votre établissement priment.</p>
      <div class="form-grid">
        ${ctx.select('Période', 'period', ctx.opt('week', `Semaine du ${ctx.fmt(ctx.week)}`, true) + ctx.opt('month', `Mois (${ctx.monthShortLabel(ctx.activeMonthStr())})`))}
        ${ctx.input('Montant à répartir (€)', 'amount', '', 'number', 'min="0" step="0.01" required')}
      </div>
      <div class="form-actions"><button type="button" class="secondary" data-close>Fermer</button><button class="primary">Calculer</button></div>
    </form>
    <div id="tips-results"></div>`
  );
  ctx.$('#tips-form').onsubmit = ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const [from, to] = f.get('period') === 'month' ? [mFrom, mTo] : [ctx.week, addDays(ctx.week, 7)];
    const rows = ctx.state.employees.map(e => ({
      id: e.id,
      minutes: Math.round(
        ctx.state.shifts
          .filter(x => x.employeeId === e.id)
          .reduce(
            (a, x) =>
              a +
              periodMinutes(x.actualStart && x.actualEnd ? { ...x, start: x.actualStart, end: x.actualEnd, pause: x.actualPause, pauseStart: '' } : x, from, to),
            0
          )
      ),
    }));
    const out = distributeTips(Number(f.get('amount')), rows);
    ctx.$('#tips-results', ctx.modal).innerHTML = out.length
      ? `<table class="report-table"><thead><tr><th>Salarié</th><th>Heures</th><th>Part</th></tr></thead><tbody>${out
          .map(r => `<tr><td><strong>${ctx.name(ctx.eById(r.id))}</strong></td><td>${ctx.hours(r.minutes)}</td><td>${r.share.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })}</td></tr>`)
          .join('')}</tbody></table>
        <div class="form-actions"><button type="button" class="secondary" id="tips-csv">Exporter CSV</button></div>`
      : '<p class="footnote">Aucune heure travaillée sur la période.</p>';
    const csvBtn = ctx.$('#tips-csv', ctx.modal);
    if (csvBtn)
      csvBtn.onclick = () =>
        ctx.download(
          `pourboires-${from}.csv`,
          ctx.encodeCsv([['Période', 'Salarié', 'Heures', 'Part (€)'], ...out.map(r => [`${from} → ${addDays(to, -1)}`, ctx.eById(r.id)?.name || '', (r.minutes / 60).toFixed(2), r.share.toFixed(2)])]),
          'text/csv;charset=utf-8'
        );
  };
}

export function eventsModal() {
  const to = addDays(ctx.week, 7);
  const list = (ctx.state.events || []).filter(ev => ev.date >= ctx.week && ev.date < to).sort((a, b) => a.date.localeCompare(b.date));
  ctx.open(
    'Événements et renforts',
    `<p class="footnote">Privatisation, match, fête… Un événement apparaît dans l’en-tête du jour ; un renfort s’ajoute aux besoins de ce jour et à la couverture.</p>
    ${
      list.length
        ? list
            .map(
              ev => `<div class="setting-line"><span><strong>${ctx.esc(ctx.days[day(ev.date)])} ${ctx.esc(ctx.fmt(ev.date))} · ${ctx.esc(ev.label)}</strong><small>${
                ev.count ? `Renfort : +${ev.count} ${ctx.esc(ev.role)} ${ctx.esc(ev.start)}–${ctx.esc(ev.end)}` : 'Sans renfort'
              }</small></span><button type="button" class="icon" data-del-event="${ctx.esc(ev.id)}" aria-label="Supprimer l’événement">×</button></div>`
            )
            .join('')
        : '<p class="footnote">Aucun événement cette semaine.</p>'
    }
    <form id="event-form">
      <div class="form-grid">
        ${ctx.input('Date', 'date', ctx.week, 'date', 'required')}
        ${ctx.input('Libellé', 'label', '', 'text', 'required maxlength="60" placeholder="Privatisation, match…"')}
        ${ctx.select('Renfort : poste', 'role', ctx.opt('', 'Aucun renfort', true) + ctx.state.roles.map(r => ctx.opt(r, r)).join(''))}
        ${ctx.input('Renfort : nombre de personnes', 'count', 1, 'number', 'min="0" max="50" step="1"')}
        ${ctx.input('Renfort : de', 'start', '18:30', 'time', '')}
        ${ctx.input('Renfort : à', 'end', '23:00', 'time', '')}
      </div>
      <div class="form-actions">
        <button type="button" class="secondary" data-close>Fermer</button>
        <button class="primary">Ajouter l’événement</button>
      </div>
    </form>`
  );
  ctx.modal.querySelectorAll('[data-del-event]').forEach(btn => {
    btn.onclick = async () => {
      ctx.state.events = (ctx.state.events || []).filter(ev => ev.id !== btn.dataset.delEvent);
      await ctx.save();
      eventsModal();
    };
  });
  ctx.$('#event-form').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const role = f.get('role');
    const item = {
      id: ctx.id(),
      date: f.get('date'),
      label: String(f.get('label') || '').trim(),
      role: role || '',
      count: role ? Math.max(0, Math.round(Number(f.get('count')) || 0)) : 0,
      start: role ? f.get('start') : '',
      end: role ? f.get('end') : '',
    };
    if (!item.date || !item.label) return ctx.toast('Indiquez la date et le libellé.', 'error');
    if (item.count && (!item.start || !item.end || item.start === item.end)) return ctx.toast('Vérifiez les horaires du renfort.', 'error');
    ctx.state.events = [...(ctx.state.events || []), item];
    await ctx.save();
    eventsModal();
    ctx.toast('Événement ajouté.');
  };
}

export function dashboardModal() {
  const months = [];
  const now = ctx.activeMonthStr();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(`${now}-15T12:00:00`);
    d.setMonth(d.getMonth() - i);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const rows = months.map(m => {
    const [from, to] = monthBounds(m);
    let worked = 0;
    let extra = 0;
    let absenceDays = 0;
    let cost = 0;
    for (const e of ctx.state.employees) {
      const p = payrollBreakdown(ctx.state, e, m);
      worked += p.worked;
      extra += p.extraTiers.reduce((a, b) => a + b, 0);
      absenceDays += Object.values(p.absenceDays).reduce((a, b) => a + b, 0);
      cost += laborCost(p.worked, e, ctx.state.settings);
    }
    const r = periodLaborRatio(ctx.state, from, to);
    return { m, worked, extra, absenceDays, cost, revenue: r.revenue, ratio: r.ratio };
  });
  const maxWorked = Math.max(1, ...rows.map(r => r.worked));
  const withCost = hasLaborCost(ctx.state.employees);
  const target = Number(ctx.state.settings.laborRatioTarget) || 0;
  ctx.open(
    'Tableau de bord sur 12 mois',
    `<table class="report-table dashboard-table">
      <thead><tr><th>Mois</th><th>Heures travaillées</th><th>Sup./compl.</th><th>Jours d’absence</th>${withCost ? '<th>Masse salariale</th><th>CA HT</th><th>Ratio MS/CA</th>' : ''}</tr></thead>
      <tbody>${rows
        .map(
          r => `<tr>
        <td><strong>${ctx.esc(ctx.monthShortLabel(r.m))} ${ctx.esc(r.m.slice(0, 4))}</strong></td>
        <td>${ctx.hours(r.worked)}<meter min="0" max="${maxWorked}" value="${Math.round(r.worked)}" aria-hidden="true"></meter></td>
        <td>${r.extra ? ctx.hours(r.extra) : '—'}</td>
        <td>${r.absenceDays || '—'}</td>
        ${
          withCost
            ? `<td>${r.cost ? ctx.euros(r.cost) : '—'}</td><td>${r.revenue ? ctx.euros(r.revenue) : '—'}</td><td class="${target && r.ratio > target ? 'over' : ''}">${
                r.ratio === null ? '—' : `${r.ratio.toFixed(1).replace('.', ',')} %${target && r.ratio > target ? ' ▲' : ''}`
              }</td>`
            : ''
        }
      </tr>`
        )
        .join('')}</tbody>
    </table>
    <p class="footnote">Heures : réalisé quand il est saisi, sinon prévu. Masse salariale estimée (taux horaire${Number(ctx.state.settings.employerChargesPercent) ? ' + charges' : ''}), ratio calculé sur les jours avec CA. Indicatif.</p>
    <div class="form-actions"><button type="button" class="primary" data-close>Fermer</button></div>`
  );
}

