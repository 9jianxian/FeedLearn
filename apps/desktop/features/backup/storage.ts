import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
type Choice={path:string;existing:boolean;counts?:[number,number]};

export function createStorage(db: Notebook) {
  let generation = 0;
  const storage = {
    reset() {
      generation++;
      storage.choice.set(null);
      storage.error.set("");
    },
    choice: signal<Choice | null>(null),
    nearby: signal<string[]>([]),
    discover() {
      try { storage.nearby.set(read<string[]>(db.nearbyLibraries())); }
      catch(e){storage.error.set(reason(e));}
    },
    inspect(index:number) {
      if(storage.busy())return;
      storage.reset();
      try {storage.choice.set(read<Choice>(db.inspectLibrary(index)));}
      catch(e){storage.error.set(reason(e));}
    },
    busy: signal(false),
    error: signal(""),
    preset(portable: boolean) {
      if (storage.busy()) return;
      storage.reset();
      try { storage.choice.set(read<{path:string;existing:boolean}>(db.storagePreset(portable))); }
      catch (e) { storage.error.set(reason(e)); }
    },
    choose() {
      if (storage.busy()) return;
      const token = ++generation;
      storage.error.set("");
      storage.choice.set(null);
      storage.busy.set(true);
      function failed(e: unknown) {
        if (token === generation) storage.error.set(reason(e));
        storage.busy.set(false);
      }
      function poll() {
        try {
          const result = read<{path: string; existing: boolean} | false | null>(db.storageChoice());
          if (result === null) { setTimeout(poll, 120); return; }
          if (token === generation) storage.choice.set(result || null);
          storage.busy.set(false);
        } catch (e) { failed(e); }
      }
      try { read(db.chooseStorage()); poll(); } catch (e) { failed(e); }
    },
    confirm() {
      if (!storage.choice() || storage.busy()) return false;
      storage.busy.set(true);
      try {
        read(db.confirmStorage());
        return true;
      } catch (e) {
        storage.choice.set(null);
        storage.error.set(reason(e));
        storage.busy.set(false);
        return false;
      }
    },
  };
  return storage;
}
