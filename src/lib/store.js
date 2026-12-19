/* Documents and their vectors live in the visitor's own browser (IndexedDB).
 * Nothing is uploaded except the text sent for embedding, and nothing is kept
 * on a server, so the app stays free to run and the files stay with whoever
 * opened it. */

const DB = 'medgraph';
const VERSION = 1;
let open;

function db() {
  open ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('documents')) d.createObjectStore('documents', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('chunks')) {
        d.createObjectStore('chunks', { keyPath: 'id' }).createIndex('doc', 'doc');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return open;
}

async function run(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const result = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(result?.result ?? result);
    tx.onerror = () => reject(tx.error);
  });
}

export const putDocument = (doc) => run('documents', 'readwrite', (s) => s.put(doc));
export const listDocuments = () => run('documents', 'readonly', (s) => s.getAll());
export const getDocument = (id) => run('documents', 'readonly', (s) => s.get(id));

export async function putChunks(chunks) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('chunks', 'readwrite');
    const store = tx.objectStore('chunks');
    for (const c of chunks) store.put(c);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export const allChunks = () => run('chunks', 'readonly', (s) => s.getAll());

export async function deleteDocument(id) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(['documents', 'chunks'], 'readwrite');
    tx.objectStore('documents').delete(id);
    const index = tx.objectStore('chunks').index('doc');
    index.openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
      const cur = e.target.result;
      if (cur) { tx.objectStore('chunks').delete(cur.primaryKey); cur.continue(); }
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAll() {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(['documents', 'chunks'], 'readwrite');
    tx.objectStore('documents').clear();
    tx.objectStore('chunks').clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
