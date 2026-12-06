// Modules annexes : rappels RH, pourboires, listes de contrôle. Fonctions pures, testables.
import { addDays } from './core.js';

export const HR_DATES = {
  trialEndDate: 'Fin de période d’essai',
  contractEndDate: 'Fin de contrat',
  medicalVisitDate: 'Visite médicale',
  trainingDate: 'Formation',
};

// Échéances à venir (horizon en jours) ou dépassées, les plus urgentes d'abord.
export function hrReminders(employees = [], today, horizonDays = 30) {
  const limit = addDays(today, horizonDays);
  const out = [];
  for (const e of employees) {
    if (e.active === false) continue;
    for (const [field, label] of Object.entries(HR_DATES)) {
      const date = e[field];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date > limit) continue;
      out.push({
        employeeId: e.id,
        field,
        label: field === 'trainingDate' && e.trainingLabel ? `${label} : ${e.trainingLabel}` : label,
        date,
        overdue: date < today,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Répartition au prorata des minutes travaillées, au centime près (le reste va aux plus grosses parts).
export function distributeTips(amount, rows = []) {
  const cents = Math.round(Number(amount) * 100);
  const eligible = rows.filter(r => r.minutes > 0);
  const total = eligible.reduce((a, r) => a + r.minutes, 0);
  if (!(cents > 0) || !total) return eligible.map(r => ({ ...r, share: 0 }));
  const base = eligible.map(r => {
    const exact = (cents * r.minutes) / total;
    return { ...r, cents: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let rest = cents - base.reduce((a, r) => a + r.cents, 0);
  [...base].sort((a, b) => b.frac - a.frac).forEach(r => {
    if (rest > 0) {
      r.cents += 1;
      rest -= 1;
    }
  });
  return base.map(({ frac, cents: c, ...r }) => ({ ...r, share: c / 100 }));
}

export const DEFAULT_CHECKLISTS = [
  { id: 'ouverture', name: 'Ouverture', items: ['Alarme désactivée, locaux vérifiés', 'Chambre froide positive (°C)', 'Chambre froide négative (°C)', 'Mise en place salle', 'Caisse et fond de caisse contrôlés'] },
  { id: 'fermeture', name: 'Fermeture', items: ['Plans de travail nettoyés et désinfectés', 'Denrées filmées, étiquetées et datées', 'Gaz et équipements coupés', 'Poubelles sorties', 'Portes fermées, alarme activée'] },
  { id: 'haccp', name: 'Relevés HACCP', items: ['Réfrigérateur cuisine (°C)', 'Réfrigérateur bar (°C)', 'Congélateur (°C)', 'Réception marchandises : température produit frais (°C)', 'Huile de friture contrôlée'] },
];

export const isTemperatureItem = label => /\(°C\)\s*$/.test(String(label));

export function checklistProgress(template, log) {
  const total = (template?.items || []).length;
  const done = (template?.items || []).filter((_, i) => log?.done?.includes(i)).length;
  return { done, total, complete: total > 0 && done === total };
}
