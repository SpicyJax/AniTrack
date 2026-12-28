// The list lives in this phone's own database, so it survives closing the app.
const open = new Promise((resolve, reject) => {
  const req = indexedDB.open('next-up', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('entries', { keyPath: 'id' });
    req.result.createObjectStore('similar', { keyPath: 'id' });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(store, mode, work) {
  const tx = (await open).transaction(store, mode);
  const req = work(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const all = (store) => run(store, 'readonly', (s) => s.getAll());
export const get = (store, id) => run(store, 'readonly', (s) => s.get(id));
export const remove = (store, id) => run(store, 'readwrite', (s) => s.delete(id));
export const put = (store, ...values) =>
  run(store, 'readwrite', (s) => {
    for (const v of values) s.put(v);
  });
