import { generateScenarios, hcrDefaultMaxDailyHours } from './core.js';
import { DEFAULT_CHECKLISTS } from './annexes.js';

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
// Coffre avec clé de secours : une clé de données aléatoire (DEK) chiffre l'état ; elle est
// elle-même chiffrée par le mot de passe (pw) et par la clé de secours (rec).
let dekRaw = null;
let wraps = null;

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

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRecoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const chars = Array.from(bytes, b => RECOVERY_ALPHABET[b & 31]).join('');
  return chars.match(/.{4}/g).join('-');
}

export function normalizeRecoveryCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const isDekVault = envelope => Boolean(envelope?.pw && typeof envelope.pw.cipher === 'string');

async function aesEncrypt(cryptoKey, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, bytes);
  return { iv: b64(iv), cipher: b64(cipher) };
}

async function aesDecrypt(cryptoKey, blob) {
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, cryptoKey, unb64(blob.cipher))
  );
}

const importDek = raw =>
  crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

// Ouvre une enveloppe (coffre ou sauvegarde) avec le mot de passe, dans les deux formats.
async function openEnvelope(envelope, password) {
  const kek = await derive(password, unb64(envelope.salt));
  if (isDekVault(envelope)) {
    const raw = await aesDecrypt(kek, envelope.pw);
    const stateKey = await importDek(raw);
    return { stateKey, raw, plain: await aesDecrypt(stateKey, envelope) };
  }
  return { stateKey: kek, raw: null, plain: await aesDecrypt(kek, envelope) };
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
    revenue: {},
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
      hourlyRate: Number(e.hourlyRate) > 0 ? Number(e.hourlyRate) : null,
      cpStartDate: /^\d{4}-\d{2}-\d{2}$/.test(e.cpStartDate || '') ? e.cpStartDate : null,
      ...Object.fromEntries(
        ['trialEndDate', 'contractEndDate', 'medicalVisitDate', 'trainingDate'].map(k => [
          k,
          /^\d{4}-\d{2}-\d{2}$/.test(e[k] || '') ? e[k] : null,
        ])
      ),
      trainingLabel: typeof e.trainingLabel === 'string' ? e.trainingLabel.slice(0, 80) : '',
      cpStartBalance: Number.isFinite(Number(e.cpStartBalance)) && e.cpStartBalance !== null && e.cpStartBalance !== '' ? Number(e.cpStartBalance) : null,
    };
  });
  next.settings.employerChargesPercent = Math.min(100, Math.max(0, Number(next.settings.employerChargesPercent) || 0));
  next.settings.laborRatioTarget = Math.min(100, Math.max(0, Number(next.settings.laborRatioTarget) || 0));
  const rawRevenue = next.revenue && typeof next.revenue === 'object' && !Array.isArray(next.revenue) ? next.revenue : {};
  const money = v => (Number(v) > 0 && Number.isFinite(Number(v)) ? Number(v) : null);
  next.revenue = Object.fromEntries(
    Object.entries(rawRevenue)
      .filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .map(([d, r]) => [d, { forecast: money(r?.forecast), actual: money(r?.actual) }])
      .filter(([, r]) => r.forecast !== null || r.actual !== null)
  );
  {
    const lock = Number(next.settings.autoLockMinutes ?? 10);
    next.settings.autoLockMinutes = Number.isFinite(lock) ? Math.min(240, Math.max(0, Math.round(lock))) : 10;
  }
  next.settings.hcrMaxDailyMigrated = true;
  next.openShifts = Array.isArray(next.openShifts) ? next.openShifts : [];
  const absenceTypes = ['cp', 'repos', 'maladie', 'formation', 'familial', 'sans_solde', 'indispo'];
  next.absences = (next.absences || []).map(a => ({ ...a, type: absenceTypes.includes(a.type) ? a.type : 'indispo' }));
  next.events = Array.isArray(next.events)
    ? next.events
        .filter(ev => ev && /^\d{4}-\d{2}-\d{2}$/.test(ev.date || '') && typeof ev.label === 'string')
        .map(ev => ({ ...ev, count: Math.max(0, Math.min(50, Math.round(Number(ev.count) || 0))) }))
    : [];
  next.settings.productivityTarget = Number(next.settings.productivityTarget) > 0 ? Number(next.settings.productivityTarget) : null;
  next.logbook = Array.isArray(next.logbook) ? next.logbook.filter(x => x && typeof x.text === 'string').slice(-500) : [];
  next.checklistLogs =
    next.checklistLogs && typeof next.checklistLogs === 'object' && !Array.isArray(next.checklistLogs)
      ? Object.fromEntries(Object.entries(next.checklistLogs).sort().slice(-2000))
      : {};
  if (!Array.isArray(next.settings.checklists) || !next.settings.checklists.length) {
    next.settings.checklists = structuredClone(DEFAULT_CHECKLISTS);
  }
  next.closedMonths = Array.isArray(next.closedMonths) ? next.closedMonths.filter(m => /^\d{4}-\d{2}$/.test(m)) : [];
  next.settings.payroll = next.settings.payroll && typeof next.settings.payroll === 'object' ? next.settings.payroll : {};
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
    ...(dekRaw && wraps?.pw ? { pw: wraps.pw, ...(wraps.rec ? { rec: wraps.rec } : {}) } : {}),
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
    let hasRecovery = false;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        lastBackupAt = parsed.lastBackupAt || null;
        hasRecovery = Boolean(parsed.rec?.cipher);
      } catch {
        lastBackupAt = null;
      }
    }
    return {
      initialized: Boolean(raw),
      logged: Boolean(key),
      lastBackupAt,
      hasRecovery,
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
      const opened = await openEnvelope(stored, data.password);
      unlocked = normalizeState(JSON.parse(dec.decode(opened.plain)));
      key = opened.stateKey;
      dekRaw = opened.raw;
      wraps = opened.raw ? { pw: stored.pw, rec: stored.rec || null } : null;
      version = raw;
      return { ok: true };
    } catch {
      throw new Error('Mot de passe incorrect ou données endommagées.');
    }
  }

  if (path === 'recover' && method === 'POST') {
    const { code, newPassword } = data || {};
    if (typeof newPassword !== 'string' || newPassword.length < 10 || newPassword.length > 256) {
      throw new Error('Le nouveau mot de passe doit contenir entre 10 et 256 caractères.');
    }
    const raw = await readRawVault();
    const stored = raw ? JSON.parse(raw) : null;
    if (!stored?.rec?.cipher) throw new Error('Aucune clé de secours n’a été créée pour ce coffre.');
    let recovered;
    let plain;
    try {
      const rk = await derive(normalizeRecoveryCode(code), unb64(stored.rec.salt));
      recovered = await aesDecrypt(rk, stored.rec);
      plain = await aesDecrypt(await importDek(recovered), stored);
    } catch {
      throw new Error('Clé de secours incorrecte.');
    }
    const newSalt = crypto.getRandomValues(new Uint8Array(16));
    const previous = { key, unlocked, version, dekRaw, wraps };
    try {
      unlocked = normalizeState(JSON.parse(dec.decode(plain)));
      dekRaw = recovered;
      key = await importDek(recovered);
      wraps = { pw: await aesEncrypt(await derive(newPassword, newSalt), recovered), rec: stored.rec };
      version = raw;
      await persist(b64(newSalt));
    } catch (e) {
      ({ key, unlocked, version, dekRaw, wraps } = previous);
      throw e;
    }
    return { ok: true };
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
      await openEnvelope(stored, String(currentPassword || ''));
    } catch {
      throw new Error('Le mot de passe actuel est incorrect.');
    }
    const newSalt = crypto.getRandomValues(new Uint8Array(16));
    const oldKey = key;
    const oldWraps = wraps;
    try {
      if (dekRaw) {
        // La clé de données ne change pas : seul son emballage par le mot de passe est refait.
        wraps = { ...wraps, pw: await aesEncrypt(await derive(newPassword, newSalt), dekRaw) };
      } else {
        key = await derive(newPassword, newSalt);
      }
      await persist(b64(newSalt));
    } catch (e) {
      key = oldKey;
      wraps = oldWraps;
      throw e;
    }
    return { ok: true };
  }

  if (path === 'recovery-key' && method === 'POST') {
    const raw = await readRawVault();
    const stored = JSON.parse(raw);
    try {
      await openEnvelope(stored, String(data?.password || ''));
    } catch {
      throw new Error('Mot de passe incorrect.');
    }
    const previous = { key, dekRaw, wraps };
    const code = generateRecoveryCode();
    try {
      let saltB64 = stored.salt;
      if (!dekRaw) {
        // Passage au format avec clé de données : l'état est re-chiffré par une clé aléatoire.
        dekRaw = crypto.getRandomValues(new Uint8Array(32));
        key = await importDek(dekRaw);
        const pwSalt = crypto.getRandomValues(new Uint8Array(16));
        saltB64 = b64(pwSalt);
        wraps = { pw: await aesEncrypt(await derive(data.password, pwSalt), dekRaw) };
      }
      const recSalt = crypto.getRandomValues(new Uint8Array(16));
      wraps = {
        ...wraps,
        rec: { salt: b64(recSalt), ...(await aesEncrypt(await derive(normalizeRecoveryCode(code), recSalt), dekRaw)) },
      };
      await persist(saltB64);
    } catch (e) {
      ({ key, dekRaw, wraps } = previous);
      throw e;
    }
    return { code };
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
      const opened = await openEnvelope(backup, data.password);
      restored = JSON.parse(dec.decode(opened.plain));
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
    dekRaw = null;
    wraps = null;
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
    cloned.revenue = {};
    cloned.events = [];
    cloned.logbook = [];
    cloned.checklistLogs = {};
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
    cloned.revenue = Object.fromEntries(Object.entries(cloned.revenue).filter(([d]) => d >= from && d < to));
    cloned.events = cloned.events.filter(ev => ev.date >= from && ev.date < to);
    cloned.published = cloned.published.filter(w => w >= from && w < to);
    cloned.publishedAt = Object.fromEntries(Object.entries(cloned.publishedAt).filter(([w]) => w >= from && w < to));
    cloned.publishedSnapshots = {};
    cloned.history = [];
    return cloned;
  }
  return cloned;
}

// Retire les données financières (taux horaires, chiffre d'affaires) d'un export en clair.
export function stripFinancialData(sourceState) {
  const next = structuredClone(sourceState);
  next.employees = (next.employees || []).map(e => ({ ...e, hourlyRate: null }));
  next.revenue = {};
  return next;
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
      if (!(Number(match.hourlyRate) > 0) && Number(incEmp.hourlyRate) > 0) {
        match.hourlyRate = Number(incEmp.hourlyRate);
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

  // 7. Événements (sans doublon date + libellé)
  const evKeys = new Set(target.events.map(ev => `${ev.date}|${ev.label}`));
  for (const ev of incoming.events || []) {
    const k = `${ev.date}|${ev.label}`;
    if (!evKeys.has(k)) {
      target.events.push({ ...ev, id: crypto.randomUUID() });
      evKeys.add(k);
    }
  }

  // 8. Chiffre d'affaires : complète les jours absents (ou remplace en mode Remplacer)
  for (const [d, r] of Object.entries(incoming.revenue || {})) {
    if (replaceDates || !target.revenue[d]) target.revenue[d] = { ...r };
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
