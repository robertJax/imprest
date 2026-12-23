// Records and receipt photos live in this phone's own storage (IndexedDB). Nothing is sent anywhere.
const opened = new Promise((ok, no) => {
  const r = indexedDB.open('imprest', 1);
  r.onupgradeneeded = () => ['imprests', 'expenses', 'photos'].forEach((s) => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
/** Runs one all-or-nothing change, and resolves only when the phone has stored it. */
const tx = async (stores, mode, work) => {
  const t = (await opened).transaction(stores, mode);
  return new Promise((ok, no) => {
    const out = work((s) => t.objectStore(s));
    t.oncomplete = () => ok(out?.result);
    t.onabort = t.onerror = () => no(t.error?.name === 'QuotaExceededError' ? new Error('The phone is out of space.') : (t.error ?? new Error('The phone could not store it.')));
  });
};
const all = async (s) => {
  const [keys, values] = await Promise.all([tx([s], 'readonly', (o) => o(s).getAllKeys()), tx([s], 'readonly', (o) => o(s).getAll())]);
  return keys.map((k, i) => [k, values[i]]);
};

const urls = new Map();
const show = (id, bytes) => urls.set(id, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
export const photoUrl = (id) => urls.get(id) ?? '';

export async function openStore() {
  navigator.storage?.persist?.().catch(() => {});
  for (const [id, bytes] of await all('photos')) show(id, bytes);
  const db = {
    doc(path) {
      const [s, id] = path.split('/');
      return { set: (v) => tx([s], 'readwrite', (o) => o(s).put(v, id)), delete: () => tx([s], 'readwrite', (o) => o(s).delete(id)) };
    },
    collection: (s) => ({
      onSnapshot(next, fail) {
        all(s).then((rows) => next({ docs: rows.map(([id, v]) => ({ id, data: () => v })), metadata: { fromCache: false } }), fail);
      },
    }),
  };
  const assets = {
    async upload(blob) {
      const id = `p${Date.now()}${Math.random().toString(36).slice(2, 8)}`, bytes = await blob.arrayBuffer();
      await tx(['photos'], 'readwrite', (o) => o('photos').put(bytes, id));
      show(id, bytes);
      return { id };
    },
    async delete(id) {
      await tx(['photos'], 'readwrite', (o) => o('photos').delete(id));
      URL.revokeObjectURL(photoUrl(id));
      urls.delete(id);
    },
  };
  return { db, assets };
}

/** Hands a file to the phone's share sheet, or downloads it where there is none. Call straight from a tap. */
export async function handOver(filename, data) {
  const types = { pdf: 'application/pdf', csv: 'text/csv', json: 'application/json' };
  const file = new File([data], filename, { type: types[filename.split('.').pop()] });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const toText = (bytes) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(new Blob([bytes])); });
export async function makeBackup() {
  const photos = [];
  for (const [id, bytes] of await all('photos')) photos.push([id, await toText(bytes)]);
  return JSON.stringify({ app: 'imprest', version: 1, imprests: await all('imprests'), expenses: await all('expenses'), photos });
}
/** Adds a backup to what is here. Records with the same id are replaced; nothing else is removed. */
export async function restoreBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { /* reported below */ }
  const rows = (x) => Array.isArray(x) && x.every((r) => Array.isArray(r) && typeof r[0] === 'string' && r[1]);
  if (b?.app !== 'imprest' || ![b.imprests, b.expenses, b.photos].every(rows)) throw new Error('This is not an Imprest backup file.');
  const photos = b.photos.map(([id, t]) => [id, Uint8Array.from(atob(t), (c) => c.charCodeAt(0)).buffer]);
  await tx(['imprests', 'expenses', 'photos'], 'readwrite', (o) => {
    b.imprests.forEach(([id, v]) => o('imprests').put(v, id));
    b.expenses.forEach(([id, v]) => o('expenses').put(v, id));
    photos.forEach(([id, v]) => o('photos').put(v, id));
  });
  return b.imprests.length;
}

/** Latest market rates in vatu, as a guide only. Kept for when there is no internet. */
export async function guideRates() {
  try {
    const r = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/vuv.min.json', { signal: AbortSignal.timeout?.(8000) });
    const j = await r.json();
    if (j?.vuv?.fjd > 0 && /^\d{4}-\d\d-\d\d$/.test(j.date)) localStorage.setItem('guide', JSON.stringify(j));
  } catch { /* use the saved copy */ }
  try { return JSON.parse(localStorage.getItem('guide')); } catch { return null; }
}
