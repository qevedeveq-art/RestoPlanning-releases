import { generateScenarios, hcrDefaultMaxDailyHours } from './core.js';

// Basculé automatiquement à true lors du build de l'application de bureau (scripts/build.js).
export const STATIC_MODE = true;
export const DEMO_MODE = false;
export const DEMO_EXPIRES_ISO = '2027-01-01T00:00:00';
export const DEMO_CONTACT_MESSAGE =
  'Contacter contact@access-ia.pro ou 0651893981 pour profiter pleinement de l’application';
export const COPYRIGHT_SIGNATURE = 'Créé par access-ia.pro, tous droits réservés.';

const vaultKey = 'restoplanning.v1';
const demoClockKey = 'restoplanning.demo.maxts';
const idbName = 'restoplanning_vault_db';
const idbStore = 'vault';
const enc = new TextEncoder();
const dec = new TextDecoder();

let key = null;
let unlocked = null;
let version = null;

export function b64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof u8.toBase64 === 'function') return u8.toBase64();
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function unb64(str) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(str);
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derive(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function initialState() {
  return {
    settings: {
      name: 'Mon restaurant',
      minRestHours: 11,
      maxAmplitudeHours: 13,
      minOpeningStaff: 1,
      lunchBreakMinutes: 30,
      dinnerBreakMinutes: 0,
      opening: [],
      closures: [],
      roleColors: {},
      workSlots: [
        { id: 'slot-midi', label: 'Service Midi', start: '11:30', end: '15:00', pause: 30 },
        { id: 'slot-soir', label: 'Service Soir', start: '18:30', end: '23:00', pause: 0 },
      ],
      presets: [
        { label: 'Midi', start: '11:30', end: '15:00', pause: 30 },
        { label: 'Soir', start: '18:30', end: '23:00', pause: 0 },
        { label: 'Continu', start: '10:00', end: '18:30', pause: 30, pauseStart: '' },
      ],
      hcrMaxDailyMigrated: true,
      lastBackupAt: null,
    },
    roles: ['Salle', 'Cuisine', 'Bar', 'Plonge'],
    employees: [],
    shifts: [],
    openShifts: [],
    absences: [],
    requirements: [],
    published: [],
    publishedAt: {},
    publishedSnapshots: {},
    templates: [],
    history: [],
  };
}

export function validState(x) {
  return Boolean(
    x &&
      typeof x === 'object' &&
      x.settings &&
      typeof x.settings === 'object' &&
      ['roles', 'employees', 'shifts', 'absences', 'requirements', 'published'].every(k =>
        Array.isArray(x[k])
      )
  );
}

export function normalizeState(x) {
  const base = initialState();
  const next = structuredClone(x);
  next.settings = { ...base.settings, ...(next.settings || {}) };
  next.settings.opening = Array.isArray(next.settings.opening) ? next.settings.opening : [];
  next.settings.closures = Array.isArray(next.settings.closures) ? next.settings.closures : [];
  next.settings.roleColors =
    next.settings.roleColors && typeof next.settings.roleColors === 'object'
      ? next.settings.roleColors
      : {};
  if (!Array.isArray(next.settings.workSlots) || !next.settings.workSlots.length) {
    next.settings.workSlots = base.settings.workSlots;
  }
  next.settings.lunchBreakMinutes = Number(next.settings.lunchBreakMinutes ?? 30);
  next.settings.dinnerBreakMinutes = Number(next.settings.dinnerBreakMinutes ?? 0);
  if (!Array.isArray(next.settings.presets) || !next.settings.presets.length) {
    next.settings.presets = base.settings.presets;
  }
  next.employees = (next.employees || []).map(e => {
    const hcrDefault = hcrDefaultMaxDailyHours(e);
    return {
      ...e,
      maxDaily: e.maxDaily ?? hcrDefault,
      workSlots: Array.isArray(e.workSlots) ? e.workSlots : [],
    };
  });
  next.settings.hcrMaxDailyMigrated = true;
  next.openShifts = Array.isArray(next.openShifts) ? next.openShifts : [];
  next.publishedAt = next.publishedAt && typeof next.publishedAt === 'object' && !Array.isArray(next.publishedAt) ? next.publishedAt : {};
  next.templates = Array.isArray(next.templates) ? next.templates : [];
  next.history = Array.isArray(next.history) ? next.history.slice(-2000) : [];
  const snapshots =
    next.publishedSnapshots && typeof next.publishedSnapshots === 'object'
      ? next.publishedSnapshots
      : {};
  const snapshotKeys = Object.keys(snapshots).sort().slice(-26);
  next.publishedSnapshots = Object.fromEntries(snapshotKeys.map(k => [k, snapshots[k]]));
  return next;
}

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(idbName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(idbStore)) {
        req.result.createObjectStore(idbStore);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readRawVault() {
  if (globalThis.restoDesktop?.readVault) {
    const desktopRaw = await globalThis.restoDesktop.readVault();
    if (desktopRaw) return desktopRaw;
    const legacy = globalThis.localStorage?.getItem(vaultKey) || null;
    if (legacy) {
      await globalThis.restoDesktop.writeVault(legacy);
      return legacy;
    }
    return null;
  }
  if (globalThis.indexedDB) {
    try {
      const db = await openIdb();
      const val = await new Promise((resolve, reject) => {
        const tx = db.transaction(idbStore, 'readonly');
        const req = tx.objectStore(idbStore).get(vaultKey);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (val) return val;
      const legacy = globalThis.localStorage?.getItem(vaultKey) || null;
      if (legacy) {
        await writeRawVault(legacy);
        return legacy;
      }
      return null;
    } catch {
      // Repli transparent vers localStorage
    }
  }
  return globalThis.localStorage?.getItem(vaultKey) || null;
}

async function writeRawVault(raw) {
  if (globalThis.restoDesktop?.writeVault) {
    await globalThis.restoDesktop.writeVault(raw);
    return;
  }
  if (globalThis.indexedDB) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(idbStore, 'readwrite');
        tx.objectStore(idbStore).put(raw, vaultKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return;
    } catch {
      // Repli transparent vers localStorage
    }
  }
  globalThis.localStorage.setItem(vaultKey, raw);
}

async function removeRawVault() {
  if (globalThis.restoDesktop?.removeVault) {
    await globalThis.restoDesktop.removeVault();
  }
  if (globalThis.indexedDB) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(idbStore, 'readwrite');
        tx.objectStore(idbStore).delete(vaultKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Ignore
    }
  }
  globalThis.localStorage?.removeItem(vaultKey);
}

async function persist(overrideSaltB64 = null) {
  const raw = await readRawVault();
  if (version !== null && raw !== version) {
    throw new Error('Les données ont changé dans une autre fenêtre. Rechargez cette page.');
  }
  const stored = raw ? JSON.parse(raw) : {};
  const saltB64 = overrideSaltB64 || stored.salt;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(unlocked))
  );
  const next = JSON.stringify({
    version: 1,
    salt: saltB64,
    iv: b64(iv),
    cipher: b64(cipher),
    lastBackupAt: unlocked?.settings?.lastBackupAt || stored.lastBackupAt || null,
  });
  await writeRawVault(next);
  version = next;
}

export async function evaluateDemoState({
  demoOverride = null,
  nowMs = Date.now(),
} = {}) {
  let isDemo = demoOverride !== null ? Boolean(demoOverride) : DEMO_MODE;
  let expiresIso = DEMO_EXPIRES_ISO;
  let contactMessage = DEMO_CONTACT_MESSAGE;
  let hostExpired = false;

  if (demoOverride === null && globalThis.restoDesktop?.getEditionInfo) {
    try {
      const info = await globalThis.restoDesktop.getEditionInfo();
      if (info && typeof info === 'object') {
        isDemo = Boolean(info.demo);
        expiresIso = info.expiresIso || expiresIso;
        contactMessage = info.contactMessage || contactMessage;
        hostExpired = Boolean(info.expired);
      }
    } catch {
      // Ignore
    }
  }

  if (!isDemo) {
    return {
      demo: false,
      demoExpired: false,
      demoExpiresIso: expiresIso,
      contactMessage,
      copyright: COPYRIGHT_SIGNATURE,
    };
  }

  const [datePart, timePart = '00:00:00'] = expiresIso.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm, ss] = timePart.split(':').map(Number);
  const deadline = new Date(y, m - 1, d, hh || 0, mm || 0, ss || 0).getTime();

  let maxTs = nowMs;
  try {
    const prev = Number(globalThis.localStorage?.getItem(demoClockKey) || 0);
    if (prev > maxTs) maxTs = prev;
    if (nowMs > prev) globalThis.localStorage?.setItem(demoClockKey, String(nowMs));
  } catch {
    // Ignore
  }

  const expired = hostExpired || maxTs >= deadline;
  if (expired) {
    key = null;
    unlocked = null;
    version = null;
  }

  return {
    demo: true,
    demoExpired: expired,
    demoExpiresIso: expiresIso,
    contactMessage,
    copyright: COPYRIGHT_SIGNATURE,
  };
}

export async function staticApi(path, method = 'GET', data) {
  const demoState = await evaluateDemoState();

  if (path === 'status') {
    if (demoState.demoExpired) {
      return {
        initialized: false,
        logged: false,
        lastBackupAt: null,
        ...demoState,
      };
    }
    const raw = await readRawVault();
    let lastBackupAt = null;
    if (raw) {
      try {
        lastBackupAt = JSON.parse(raw).lastBackupAt || null;
      } catch {
        lastBackupAt = null;
      }
    }
    return {
      initialized: Boolean(raw),
      logged: Boolean(key),
      lastBackupAt,
      ...demoState,
    };
  }

  if (demoState.demoExpired) {
    throw new Error(demoState.contactMessage);
  }

  if (path === 'login') {
    if (
      typeof data?.password !== 'string' ||
      data.password.length < 10 ||
      data.password.length > 256
    ) {
      throw new Error('Le mot de passe doit contenir entre 10 et 256 caractères.');
    }
    const raw = await readRawVault();
    if (!raw) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = b64(salt);
      key = await derive(data.password, salt);
      unlocked = initialState();
      const bootstrap = JSON.stringify({ version: 1, salt: saltB64 });
      await writeRawVault(bootstrap);
      version = bootstrap;
      try {
        await persist(saltB64);
      } catch (e) {
        key = null;
        unlocked = null;
        version = null;
        await removeRawVault();
        throw e;
      }
      return { ok: true };
    }
    try {
      const stored = JSON.parse(raw);
      const candidate = await derive(data.password, unb64(stored.salt));
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(stored.iv) },
        candidate,
        unb64(stored.cipher)
      );
      unlocked = normalizeState(JSON.parse(dec.decode(plaintext)));
      key = candidate;
      version = raw;
      return { ok: true };
    } catch {
      throw new Error('Mot de passe incorrect ou données endommagées.');
    }
  }

  if (!key) throw new Error('Connexion nécessaire.');

  if (path === 'password' && method === 'POST') {
    const { currentPassword, newPassword } = data || {};
    if (typeof newPassword !== 'string' || newPassword.length < 10 || newPassword.length > 256) {
      throw new Error('Le nouveau mot de passe doit contenir entre 10 et 256 caractères.');
    }
    const raw = await readRawVault();
    const stored = JSON.parse(raw);
    try {
      const verifyKey = await derive(String(currentPassword || ''), unb64(stored.salt));
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(stored.iv) },
        verifyKey,
        unb64(stored.cipher)
      );
    } catch {
      throw new Error('Le mot de passe actuel est incorrect.');
    }
    const newSalt = crypto.getRandomValues(new Uint8Array(16));
    const oldKey = key;
    try {
      key = await derive(newPassword, newSalt);
      await persist(b64(newSalt));
    } catch (e) {
      key = oldKey;
      throw e;
    }
    return { ok: true };
  }

  if (path === 'backup' && method === 'GET') {
    unlocked.settings.lastBackupAt = new Date().toISOString();
    await persist();
    const raw = await readRawVault();
    return JSON.parse(raw);
  }

  if (path === 'restore' && method === 'POST') {
    const backup = data?.backup;
    if (!backup || backup.version !== 1 || typeof data.password !== 'string') {
      throw new Error('Sauvegarde chiffrée invalide.');
    }
    let restored;
    try {
      const backupKey = await derive(data.password, unb64(backup.salt));
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(backup.iv) },
        backupKey,
        unb64(backup.cipher)
      );
      restored = JSON.parse(dec.decode(plaintext));
    } catch {
      throw new Error('Mot de passe de sauvegarde incorrect ou fichier endommagé.');
    }
    if (!validState(restored)) {
      throw new Error('Contenu de sauvegarde invalide.');
    }
    const old = unlocked;
    unlocked = normalizeState(restored);
    try {
      await persist();
    } catch (e) {
      unlocked = old;
      throw e;
    }
    return { ok: true };
  }

  if (path === 'logout') {
    key = null;
    unlocked = null;
    version = null;
    return { ok: true };
  }

  if (path === 'state' && method === 'GET') {
    return structuredClone(unlocked);
  }

  if (path === 'state' && method === 'POST') {
    if (!validState(data)) throw new Error('Données invalides.');
    const old = unlocked;
    unlocked = normalizeState(data);
    try {
      await persist();
    } catch (e) {
      unlocked = old;
      throw new Error(
        e.message || 'Enregistrement impossible : vérifiez l’espace disque disponible.'
      );
    }
    return { ok: true };
  }

  if (path === 'generate' && method === 'POST') {
    return {
      scenarios: generateScenarios(unlocked, data.week, {
        date: data.date,
        count: data.count,
        objective: data.objective,
      }),
    };
  }

  throw new Error('Action inconnue.');
}

export async function packTransferPayload(payloadObj, transferPassword = '') {
  const cleanPass = String(transferPassword || '').trim();
  if (!cleanPass) {
    return {
      restoTransfer: 1,
      encrypted: false,
      exportedAt: new Date().toISOString(),
      payload: payloadObj,
    };
  }
  if (cleanPass.length < 6) {
    throw new Error('Le code de protection du transfert doit contenir au moins 6 caractères.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const tKey = await derive(cleanPass, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    tKey,
    enc.encode(JSON.stringify(payloadObj))
  );
  return {
    restoTransfer: 1,
    encrypted: true,
    exportedAt: new Date().toISOString(),
    salt: b64(salt),
    iv: b64(iv),
    cipher: b64(cipher),
  };
}

export async function unpackTransferPayload(envelope, transferPassword = '') {
  if (!envelope || typeof envelope !== 'object') {
    throw new Error('Fichier de transfert invalide.');
  }
  if (envelope.restoTransfer === 1 && !envelope.encrypted && envelope.payload) {
    if (!validState(envelope.payload)) throw new Error('Contenu de transfert invalide.');
    return normalizeState(envelope.payload);
  }
  if (envelope.restoTransfer === 1 && envelope.encrypted) {
    try {
      const tKey = await derive(String(transferPassword || ''), unb64(envelope.salt));
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(envelope.iv) },
        tKey,
        unb64(envelope.cipher)
      );
      const payload = JSON.parse(dec.decode(plain));
      if (!validState(payload)) throw new Error('Contenu de transfert invalide.');
      return normalizeState(payload);
    } catch {
      throw new Error('Code de transfert incorrect ou fichier endommagé.');
    }
  }
  if (validState(envelope)) {
    return normalizeState(envelope);
  }
  throw new Error('Format de fichier non reconnu.');
}

export function buildInstanceExportState(sourceState, { scope = 'all', from = '', to = '' } = {}) {
  const cloned = normalizeState(sourceState);
  if (scope === 'config') {
    cloned.shifts = [];
    cloned.openShifts = [];
    cloned.published = [];
    cloned.publishedAt = {};
    cloned.publishedSnapshots = {};
    cloned.history = [];
    return cloned;
  }
  if ((scope === 'week' || scope === 'month') && from && to) {
    cloned.shifts = cloned.shifts.filter(s => s.date >= from && s.date < to);
    cloned.openShifts = cloned.openShifts.filter(s => s.date >= from && s.date < to);
    cloned.absences = cloned.absences.filter(a => a.end >= from && a.start < to);
    cloned.published = cloned.published.filter(w => w >= from && w < to);
    cloned.publishedAt = Object.fromEntries(Object.entries(cloned.publishedAt).filter(([w]) => w >= from && w < to));
    cloned.publishedSnapshots = {};
    cloned.history = [];
    return cloned;
  }
  return cloned;
}

export function mergeInstanceState(currentState, incomingRaw, { replaceDates = false } = {}) {
  const target = normalizeState(currentState);
  const incoming = normalizeState(incomingRaw);

  // 1. Postes & couleurs
  for (const r of incoming.roles) {
    if (!target.roles.includes(r)) target.roles.push(r);
  }
  target.settings.roleColors = {
    ...(incoming.settings.roleColors || {}),
    ...(target.settings.roleColors || {}),
  };

  // 2. Plages travaillées globales (ajoute celles qui n'existent pas encore)
  const existingSlotKeys = new Set(
    (target.settings.workSlots || []).map(s => `${s.label}|${s.start}|${s.end}`)
  );
  for (const sl of incoming.settings.workSlots || []) {
    const k = `${sl.label}|${sl.start}|${sl.end}`;
    if (!existingSlotKeys.has(k)) {
      target.settings.workSlots.push({ ...sl, id: crypto.randomUUID() });
      existingSlotKeys.add(k);
    }
  }

  // 3. Employés : réconcilier par id exact ou par nom (insensible à la casse)
  const empIdMap = new Map();
  for (const incEmp of incoming.employees) {
    const exact = target.employees.find(e => e.id === incEmp.id);
    const names = target.employees.filter(e => e.name.trim().toLowerCase() === incEmp.name.trim().toLowerCase());
    if (!exact && names.length > 1) {
      throw new Error(`Import impossible : plusieurs salariés portent le nom « ${incEmp.name} ». Vérifiez les homonymes.`);
    }
    const match = exact || names[0];
    if (match) {
      empIdMap.set(incEmp.id, match.id);
      match.roles = [...new Set([...(match.roles || []), ...(incEmp.roles || [])])];
      if ((!match.workSlots || !match.workSlots.length) && incEmp.workSlots?.length) {
        match.workSlots = structuredClone(incEmp.workSlots);
      }
    } else {
      const newId = incEmp.id || crypto.randomUUID();
      empIdMap.set(incEmp.id, newId);
      target.employees.push({ ...structuredClone(incEmp), id: newId });
    }
  }

  // 4. Ouvertures & besoins (sans doublon)
  const openKeys = new Set(
    target.settings.opening.map(o => `${o.weekday}|${o.start}|${o.end}`)
  );
  for (const o of incoming.settings.opening) {
    const k = `${o.weekday}|${o.start}|${o.end}`;
    if (!openKeys.has(k)) {
      target.settings.opening.push({ ...o, id: crypto.randomUUID() });
      openKeys.add(k);
    }
  }

  const reqKeys = new Set(
    target.requirements.map(r => `${r.weekday}|${r.role}|${r.start}|${r.end}`)
  );
  for (const r of incoming.requirements) {
    const k = `${r.weekday}|${r.role}|${r.start}|${r.end}`;
    if (!reqKeys.has(k)) {
      target.requirements.push({ ...r, id: crypto.randomUUID() });
      reqKeys.add(k);
    }
  }

  // 5. Absences
  const absKeys = new Set(
    target.absences.map(a => `${a.employeeId}|${a.start}|${a.end}`)
  );
  for (const a of incoming.absences) {
    const mappedEmpId = empIdMap.get(a.employeeId) || a.employeeId;
    const k = `${mappedEmpId}|${a.start}|${a.end}`;
    if (!absKeys.has(k)) {
      target.absences.push({ ...a, id: crypto.randomUUID(), employeeId: mappedEmpId });
      absKeys.add(k);
    }
  }

  // 6. Services
  if (incoming.shifts.length) {
    if (replaceDates) {
      const importedDates = new Set(incoming.shifts.map(s => s.date));
      target.shifts = target.shifts.filter(s => !importedDates.has(s.date));
    }
    const shiftKeys = new Set(
      target.shifts.map(s => `${s.employeeId}|${s.date}|${s.start}|${s.end}|${s.role}`)
    );
    for (const s of incoming.shifts) {
      const mappedEmpId = empIdMap.get(s.employeeId) || s.employeeId;
      const k = `${mappedEmpId}|${s.date}|${s.start}|${s.end}|${s.role}`;
      if (!shiftKeys.has(k)) {
        target.shifts.push({ ...s, id: crypto.randomUUID(), employeeId: mappedEmpId });
        shiftKeys.add(k);
      }
    }
  }

  const openIds = new Set(target.openShifts.map(s => s.id));
  for (const slot of incoming.openShifts) {
    if (!openIds.has(slot.id)) {
      target.openShifts.push(structuredClone(slot));
      openIds.add(slot.id);
    }
  }

  return normalizeState(target);
}
