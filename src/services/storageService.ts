/**
 * IndexedDB persistence. Projects are stored as validated JSON documents; the
 * `assets` store is reserved for raster layer pixels and imported images
 * (Blobs), so large binary data never bloats the project JSON.
 */
import type { ProjectDocument } from '@/types/document';
import { validateProject } from './projectService';

const DB_NAME = 'prodraw';
const DB_VERSION = 1;

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  objectCount: number;
  thumbnail?: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is not available in this browser.'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('summaries')) db.createObjectStore('summaries', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the project database.'));
    req.onblocked = () => reject(new Error('The project database is blocked by another tab.'));
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(stores, mode);
        let result: T;
        const req = fn(t);
        if (req) req.onsuccess = () => (result = req.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error ?? new Error('Storage transaction failed.'));
        t.onabort = () => reject(t.error ?? new Error('Storage transaction aborted (storage may be full).'));
      }),
  );
}

export async function saveProject(doc: ProjectDocument, thumbnail?: string): Promise<void> {
  // Validate before writing so a corrupted in-memory state never overwrites a good save.
  validateProject(JSON.parse(JSON.stringify(doc)));
  const summary: ProjectSummary = { id: doc.id, name: doc.name, updatedAt: Date.now(), objectCount: Object.keys(doc.objects).length, thumbnail };
  await tx(['projects', 'summaries'], 'readwrite', (t) => {
    t.objectStore('projects').put(doc);
    t.objectStore('summaries').put(summary);
  });
}

export async function loadProject(id: string): Promise<ProjectDocument> {
  const raw = await tx<unknown>(['projects'], 'readonly', (t) => t.objectStore('projects').get(id));
  if (!raw) throw new Error('Project not found.');
  return validateProject(raw);
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await tx<ProjectSummary[]>(['summaries'], 'readonly', (t) => t.objectStore('summaries').getAll());
  return (all ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string): Promise<void> {
  await tx(['projects', 'summaries'], 'readwrite', (t) => {
    t.objectStore('projects').delete(id);
    t.objectStore('summaries').delete(id);
    t.objectStore('assets').delete(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`));
  });
}

export async function putAsset(key: string, blob: Blob): Promise<void> {
  await tx(['assets'], 'readwrite', (t) => {
    t.objectStore('assets').put(blob, key);
  });
}

export async function getAsset(key: string): Promise<Blob | undefined> {
  return tx<Blob | undefined>(['assets'], 'readonly', (t) => t.objectStore('assets').get(key));
}
