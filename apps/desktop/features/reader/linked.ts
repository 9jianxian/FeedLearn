import type { PreferencesStore } from "../settings/preferences";

// Device preference only. No path from a note, imported backup or PDF metadata
// is allowed to drive the local file reader.
export function pdfLinks(directory: string,storage:PreferencesStore) {
  const key = "feedlearn.pdfLinks.v1:" + directory;
  const links = new Map<string, string>();
  let writable = true;
  const ready = storage.getItem(key).then(raw => {
    if (raw) for (const row of JSON.parse(raw)) {
      if (Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string" && row[1]) {
        links.set(row[0], row[1]);
      }
    }
  }).catch(() => { writable = false; links.clear(); });

  let pending = ready;
  function update(action: () => void) {
    const task = pending.then(async () => {
      if (!writable) throw new Error();
      const before = new Map(links);
      action();
      try {
        if (links.size) await storage.setItem(key, JSON.stringify([...links]));
        else if (before.size) await storage.removeItem(key);
      } catch (e) {
        links.clear();
        for (const [name, path] of before) links.set(name, path);
        throw e;
      }
    });
    pending = task.catch(() => {});
    return task;
  }
  return {
    async get(name: string) { await pending; return links.get(name); },
    save: (name: string, path: string) => update(() => links.set(name, path)),
    remove: (names?: Set<string>) => update(() => {
      if (!names) links.clear();
      else for (const name of names) links.delete(name);
    }),
  };
}
