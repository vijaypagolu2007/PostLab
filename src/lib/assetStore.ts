// Keep fallback records independent of IndexedDB. A stale UI snapshot must
// never replace the asset list belonging to other drafts or tabs.
export function assetStore<T extends { id: string; sizeBytes: number; uploadedAt: number }>(
  open: () => Promise<IDBDatabase | null>,
  storeName: string,
  key: string,
  limit: number,
  sanitize: (value: unknown) => T | null,
) {
  function fallback(): T[] {
    const rows = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(rows)) throw new Error('Unreadable asset list');
    return rows.map((row) => {
      const record = sanitize(row);
      if (!record) throw new Error('Unreadable asset');
      return record;
    });
  }

  function updateFallback(id: string, record?: T): boolean {
    try {
      const rows = fallback();
      const next = rows.filter((row) => row.id !== id);
      if (!record && next.length === rows.length) return true;
      if (record) {
        next.push(record);
        if (next.reduce((sum, row) => sum + row.sizeBytes, 0) > limit) return false;
      }
      window.localStorage.setItem(key, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  }

  async function load(): Promise<T[]> {
    const db = await open();
    let rows: T[] = [];
    if (db) {
      try {
        rows = await new Promise<T[]>((resolve, reject) => {
          const req = db.transaction(storeName).objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result.map(sanitize).filter((r): r is T => r !== null));
          req.onerror = () => reject(req.error);
        });
      } catch (error) {
        const backup = fallback();
        if (!backup.length) throw error;
        return backup;
      } finally {
        db.close();
      }
    }
    const merged = new Map(rows.map((row) => [row.id, row]));
    try {
      for (const row of fallback()) merged.set(row.id, row);
    } catch (error) {
      if (!db) throw error;
    }
    return [...merged.values()].sort((a, b) => a.uploadedAt - b.uploadedAt);
  }

  async function change(id: string, record?: T, canRemove?: () => boolean): Promise<boolean> {
    const db = await open();
    try {
      if (!record && !canRemove?.()) return false;
      if (!db) {
        if (!record && !fallback().some((row) => row.id === id)) return false;
        return updateFallback(id, record);
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore(storeName);
        if (record) store.put(record);
        else store.delete(id);
      });
      return !!record || (canRemove?.() === true && updateFallback(id));
    } catch {
      return !!record && updateFallback(id, record);
    } finally {
      db?.close();
    }
  }

  return {
    load,
    save: (record: T) => change(record.id, record),
    remove: (id: string, canRemove: () => boolean) => change(id, undefined, canRemove),
  };
}
