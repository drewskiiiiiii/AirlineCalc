/* Persistence: IndexedDB key-value store with a localStorage fallback (e.g. file:// in some browsers or private mode). */
(function (root) {
  const DB = 'mil-airline-planner', STORE = 'kv';
  let dbp = null, mode = 'indexeddb';
  const mem = {};
  const ls = { // localStorage, or memory if storage is blocked (sandboxed frames)
    get(k) { try { return localStorage.getItem(k); } catch (e) { mode = 'memory'; return mem[k] ?? null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mode = 'memory'; mem[k] = v; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    }).catch(() => { mode = 'localStorage'; return null; });
    return dbp;
  }
  async function get(key) {
    const db = await open();
    if (!db) { const v = ls.get(DB + ':' + key); return v ? JSON.parse(v) : undefined; }
    return new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  }
  async function set(key, val) {
    const db = await open();
    if (!db) { ls.set(DB + ':' + key, JSON.stringify(val)); return; }
    return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(JSON.parse(JSON.stringify(val)), key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }
  async function del(key) {
    const db = await open();
    if (!db) { ls.del(DB + ':' + key); return; }
    return new Promise(res => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = res; });
  }
  root.Store = { get, set, del, mode: () => mode };
})(this);
