/**
 * Saves quiz projects in the browser (IndexedDB), in their own database so
 * they never touch ProDraw's drawings.
 */
import { fixProject, type QuizProject } from './model';

const DB = 'prodraw-quiz';
const STORE = 'projects';
const LAST = 'prodraw.quiz.last';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const tx = db.transaction(STORE, mode);
      const req = f(tx.objectStore(STORE));
      tx.oncomplete = () => res(req.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveQuiz(p: QuizProject): Promise<void> {
  await run('readwrite', (s) => s.put(p));
  localStorage.setItem(LAST, p.id);
}

export async function loadQuiz(id: string): Promise<QuizProject | null> {
  const p = await run<QuizProject | undefined>('readonly', (s) => s.get(id));
  return p ? fixProject(p) : null;
}

export async function listQuizzes(): Promise<{ id: string; title: string; updated: number }[]> {
  const all = await run<QuizProject[]>('readonly', (s) => s.getAll());
  return all.map((p) => ({ id: p.id, title: p.title, updated: p.updated })).sort((a, b) => b.updated - a.updated);
}

export async function deleteQuiz(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}

export const lastQuizId = () => localStorage.getItem(LAST);
