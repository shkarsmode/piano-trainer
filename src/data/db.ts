import { openDB, type IDBPDatabase } from 'idb';

const NAME = 'piano-trainer';

let dbp: Promise<IDBPDatabase | null> | null = null;
const memory = new Map<string, Map<string, unknown>>();

function db(): Promise<IDBPDatabase | null> {
  if (!dbp) {
    dbp = openDB(NAME, 1, {
      upgrade(d) {
        d.createObjectStore('kv');
        d.createObjectStore('songs');
        d.createObjectStore('progress');
        d.createObjectStore('days');
      },
    }).catch((e) => {
      console.warn('IndexedDB недоступна, данные будут только в памяти', e);
      return null;
    });
  }
  return dbp;
}

type StoreName = 'kv' | 'songs' | 'progress' | 'days';

const mem = (store: StoreName) => {
  let m = memory.get(store);
  if (!m) memory.set(store, (m = new Map()));
  return m;
};

export async function dbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  const d = await db();
  if (!d) return mem(store).get(key) as T | undefined;
  return (await d.get(store, key)) as T | undefined;
}

export async function dbPut<T>(store: StoreName, key: string, value: T): Promise<void> {
  const d = await db();
  if (!d) {
    mem(store).set(key, value);
    return;
  }
  await d.put(store, value, key);
}

export async function dbDelete(store: StoreName, key: string): Promise<void> {
  const d = await db();
  if (!d) {
    mem(store).delete(key);
    return;
  }
  await d.delete(store, key);
}

export async function dbAll<T>(store: StoreName): Promise<T[]> {
  const d = await db();
  if (!d) return [...mem(store).values()] as T[];
  return (await d.getAll(store)) as T[];
}
