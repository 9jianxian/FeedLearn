import { signal } from "nsh";

// Each owner keeps one active generation. Cancelling also releases any native
// result kept for pagination or for a later, explicit import confirmation.
export function createTask<T>(options: {
  interval: number;
  poll: () => T | null;
  cancel: () => void;
  done: (value: T) => void;
  guard: (action: () => void) => void;
}) {
  const busy = signal(false);
  let generation = 0;
  let timer: number | undefined;

  function cancel() {
    generation++;
    clearTimeout(timer);
    busy.set(false);
    options.cancel();
  }

  function run(start: () => void, delay = 0) {
    const token = ++generation;
    clearTimeout(timer);
    busy.set(true);
    function tick(first: boolean) {
      if (token !== generation) return;
      options.guard(() => {
        if (first) start();
        const result = options.poll();
        if (token !== generation) return;
        if (result === null) {
          timer = setTimeout(() => tick(false), options.interval);
        } else {
          busy.set(false);
          options.done(result);
        }
      });
    }
    if (delay) timer = setTimeout(() => tick(true), delay);
    else tick(true);
  }
  return { busy, run, cancel };
}
