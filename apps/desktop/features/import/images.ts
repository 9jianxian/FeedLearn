import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import { tr } from "../i18n";

type Preview = { count: number; hosts?: string[]; save?: boolean; saved?:number };
export function imageImport(db: Notebook) {
  const info = signal<Preview>({ count: 0 });
  const copy = signal(false), network = signal(false), busy = signal(false);
  const error = signal(""), incomplete = signal(false);
  let generation = 0;
  function reset() {
    generation++;
    info.set({ count: 0 });
    busy.set(false);
    incomplete.set(false);
    error.set("");
    network.set(false);
  }
  function preview(name: string) {
    reset();
    const value = read<Preview>(db.mediaPreview(name));
    info.set(value);
    copy.set(!!value.save);
  }
  function prepare(commit: () => void) {
    if (busy()) return;
    if (!copy() || !info().count) { db.linkImages(); commit(); return; }
    if (incomplete()) { commit(); return; }
    const token = ++generation;
    busy.set(true);
    error.set("");
    function fail(e: unknown) { busy.set(false); error.set(reason(e)); }
    function poll() {
      if (token !== generation) return;
      try {
        const value = read<null | false | {missing: number}>(db.pollImages());
        if (value === null) { setTimeout(poll, 100); return; }
        busy.set(false);
        if (!value) return;
        if (value.missing) {
          incomplete.set(true);
          error.set(tr("有 {0} 张未保存，可重试或保留文字继续。", value.missing));
        } else commit();
      } catch (e) { fail(e); }
    }
    try { read(db.prepareImages(network())); poll(); } catch (e) { fail(e); }
  }
  function change(save: boolean, remote = false) {
    incomplete.set(false); error.set(""); copy.set(save); network.set(remote);
  }
  return { info, busy, error, incomplete, copy, network, preview, reset, prepare, change };
}
