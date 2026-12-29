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
  function actions(){
    const anchor=reader.current()!;
    const start=performance.now();
    reader.notes.open();
    if(reader.overlay()!=="notes"||reader.notes.filtered().length!==documents)throw Error("Invalid source list");
    const sourcesMs=performance.now()-start;
    reader.close();
    const saved=reader.counts().favorite!;
    const flag=performance.now();
    reader.toggle("favorite");
    if(reader.current()?.favorite===anchor.favorite||reader.counts().favorite!==saved+(anchor.favorite?-1:1))throw Error("Favorite not reflected");
    const flagMs=performance.now()-flag;
    reader.toggle("favorite");
    if(reader.counts().favorite!==saved)throw Error("Favorite count not restored");
    const detail=performance.now();
    reader.openDetail();
    if(reader.overlay()!=="detail"||reader.current()?.id!==anchor.id||reader.current()?.lastRead==null)throw Error("Invalid detail");
    const sectionMs=performance.now()-detail;
    reader.close();
    console.log("ACTIONS",JSON.stringify({sourcesMs,flagMs,sectionMs}));
  }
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
        reader.close();
        actions();
        if(documents>2){
          const anchor=reader.current()?.id;
          const begin=performance.now();
          await reader.shuffle();
          const ids=reader.visible().map(c=>c.id);
          const shuffleMs=performance.now()-begin;
          if(anchor!==ids[0] || new Set(ids).size!==documents*5000+6)throw new Error("Invalid shuffled scope");
          // Keep the same 50 moves per UI turn used by the sequential walk.
          // Each yield is outside the timed shuffle, with every move checked.
          const yieldTurn=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
          for(let i=1;i<=250;i++){
            if((i-1)%50===0)await yieldTurn();
            reader.move(1);
            if(reader.current()?.id!==ids[i]||!reader.current()?.summary)throw new Error("Invalid forward order");
          }
          for(let i=249;i>=0;i--){
            if((249-i)%50===0)await yieldTurn();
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
