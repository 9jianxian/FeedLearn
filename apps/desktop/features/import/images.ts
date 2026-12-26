import { signal } from "nsh";
import type { Notebook } from "feedlearn-native";
import { read, reason } from "../native";
import { tr } from "../i18n";

type Preview = { count: number; hosts?: string[]; save?: boolean; saved?:number; pdf?:boolean; size?:number; original?:boolean; partial?:boolean };
type Progress = {running:true; done:number; total:number; failed:number; bytes:number};
type Failure = {number:number;location:string;reason:string};
type Result = Progress | {running?:false;missing:number;failures:Failure[]};
export function imageImport(db: Notebook) {
  const info = signal<Preview>({ count: 0 });
  const temporary=signal(false);
  const copy = signal(false), network = signal(false), busy = signal(false);
  const error = signal(""), incomplete = signal(false);
  const progress = signal<Progress|null>(null), failures = signal<Failure[]>([]);
  let generation = 0;
  function reset() {
    generation++;
    failures.set([]); progress.set(null);
    info.set({ count: 0 });
    temporary.set(false);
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
  function prepare(commit: () => void, folder?:number[]) {
    if (busy()) return;
    if (!folder && (!copy() || (!info().count && !info().pdf))) { db.linkImages(); commit(); return; }
    if (incomplete()) { commit(); return; }
    const token = ++generation;
    failures.set([]); progress.set(null);
    busy.set(true);
    error.set("");
    function fail(e: unknown) { busy.set(false); error.set(reason(e)); }
    function poll() {
      if (token !== generation) return;
      try {
        const value = read<false | Result>(db.pollImages());
        if (value && value.running) { progress.set(value); setTimeout(poll, 90); return; }
        busy.set(false);
        if (!value) return;
        if (value.missing) {
          failures.set(value.failures);
          incomplete.set(true);
          error.set(tr("有 {0} 张未保存，可重试或保留文字继续。", value.missing));
        } else commit();
      } catch (e) { fail(e); }
    }
    try {
      if (folder) read(db.prepareFolderImages(JSON.stringify(folder)));
      else read(db.prepareImages(network()));
      poll();
    } catch (e) { fail(e); }
  }
  function change(save: boolean, remote = false) {
    failures.set([]); progress.set(null);
    incomplete.set(false); error.set(""); copy.set(save); network.set(remote);
  }
  return { info, busy, error, incomplete, temporary, copy, network, preview, reset, prepare, change, progress, failures };
}
