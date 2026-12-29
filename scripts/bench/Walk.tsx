import { documents } from "../fixture";
import { mount, signal, Text, untracked, View } from "nsh";
import { Window } from "nsh/desktop";
import { createReader } from "../reader";

// Isolate the reader and native database from rendering and test-agent waits.
function Walk() {
  const start = performance.now();
  const reader = createReader();
  const status = signal("ready " + untracked(() => reader.cards().length));
  const startupMs = performance.now() - start;
  if (!untracked(() => reader.index() === 0 && reader.current()?.summary)) throw new Error("Missing first card");
  console.log("WALK", JSON.stringify({ count: 0, startupMs }));
  let count = 0;
  let times: number[] = [];
  function step() {
    if (count === 6000) {
      const before = performance.now();
      reader.search();
      reader.setQuery("笔记2第1234节");
      async function check() {
        if (reader.searching() && performance.now() - before < 10000) {
          setTimeout(check, 16);
          return;
        }
        const matches = reader.results();
        if (reader.overlay() !== "search" || matches.length !== 1 || !matches[0].summary ||
            !matches[0].title.startsWith("笔记2第1234节")) {
          throw new Error("Search did not return the expected card");
        }
        console.log("WALK", JSON.stringify({ count: "search", searchMs: performance.now() - before }));
        if(documents>2){
          reader.close();
          const anchor=reader.current()?.id;
          const begin=performance.now();
          await reader.shuffle();
          const ids=reader.visible().map(c=>c.id);
          const shuffleMs=performance.now()-begin;
          if(anchor!==ids[0] || new Set(ids).size!==documents*5000+6)throw new Error("Invalid shuffled scope");
          for(let i=1;i<=250;i++){
            reader.move(1);
            if(reader.current()?.id!==ids[i]||!reader.current()?.summary)throw new Error("Invalid forward order");
          }
          for(let i=249;i>=0;i--){
            reader.move(-1);
            if(reader.current()?.id!==ids[i]||!reader.current()?.summary)throw new Error("Invalid backward order");
          }
          console.log("ROUND",JSON.stringify({count:ids.length,shuffleMs,steps:500}));
        }
        status.set("search ok");
      }
      check();
      return;
    }
    for (let j = 0; j < 50; j++) {
      const before = performance.now();
      reader.move(1);
      const card = reader.current();
      const at = reader.index();
      times.push(performance.now() - before);
      count++;
      const section = count % 5000;
      const title = `笔记${documents - Math.floor(count / 5000)}第${section}节`;
      if (reader.overlay() || at !== count || !card?.summary || !card.title.startsWith(title)) {
        throw new Error(`Unexpected card at ${count}: ${reader.message()}`);
      }
    }
    if (count % 500 === 0) {
      times.sort((a, b) => a - b);
      console.log("WALK", JSON.stringify({
        count, avgMs: times.reduce((a, b) => a + b, 0) / times.length,
        p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      }));
      times = [];
    }
    status.set("done " + count);
  }
  return <View><Text>{status()}</Text><View testID="walk" onPress={step}><Text>walk</Text></View></View>;
}

mount(() => <Window id="main" title="FeedLearn benchmark">{Walk}</Window>);
