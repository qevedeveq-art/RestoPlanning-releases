// Édition web installable (PWA) : fonctionnement hors ligne et mises à jour.
// Les données restent chiffrées dans ce navigateur ; seul le programme est téléchargé.
const VERSION = "1.1.14";

let registration = null;
const ready = (async () => {
  if (!('serviceWorker' in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
  } catch {
    registration = null;
  }
  return registration;
})();

// Demande au navigateur de ne pas effacer les données de lui-même.
try {
  navigator.storage?.persist?.();
} catch {
  // Sans effet si non pris en charge
}

function compare(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

function waitInstalled(worker, ms = 60000) {
  return new Promise(resolve => {
    if (!worker) return resolve(null);
    if (worker.state === 'installed') return resolve(worker);
    const timer = setTimeout(() => resolve(null), ms);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        clearTimeout(timer);
        resolve(worker);
      } else if (worker.state === 'redundant') {
        clearTimeout(timer);
        resolve(null);
      }
    });
  });
}

async function latestInfo() {
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

async function check() {
  const reg = await ready;
  if (!reg) return { status: 'error', current: VERSION, message: 'Mises à jour indisponibles dans ce navigateur.' };
  try {
    await reg.update();
  } catch {
    return { status: 'error', current: VERSION, message: 'Connexion indisponible.' };
  }
  const waiting = reg.waiting || (await waitInstalled(reg.installing));
  if (!waiting || !navigator.serviceWorker.controller) {
    return { status: 'uptodate', current: VERSION, version: VERSION };
  }
  const info = await latestInfo();
  const version = typeof info.version === 'string' ? info.version : '';
  if (version && compare(version, VERSION) <= 0) return { status: 'uptodate', current: VERSION, version: VERSION };
  return {
    status: 'available',
    current: VERSION,
    version: version || 'nouvelle',
    date: typeof info.date === 'string' ? info.date.slice(0, 10) : '',
    notes: typeof info.notes === 'string' ? info.notes.slice(0, 2000) : '',
  };
}

async function install() {
  const reg = await ready;
  const waiting = reg && (reg.waiting || (await waitInstalled(reg.installing)));
  if (!waiting) throw new Error('Aucune mise à jour prête. Rechargez la page.');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('La mise à jour ne s’est pas activée. Fermez et rouvrez RestoPlanning.')), 30000);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  });
  location.reload();
  return { ok: true };
}

globalThis.restoWeb = {
  version: VERSION,
  updates: { check: () => check(), install, onProgress: () => {} },
};
