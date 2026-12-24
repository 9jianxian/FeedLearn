import { documents } from "../fixture";
import { expect, open, test } from "nsh/test";

test("6000 first visits retain correct positions and summaries", async () => {
  const app = await open("./Walk.tsx", { platform: "windows", width: 1120, height: 800 });
  expect(app.texts()).toContain("ready "+(documents*5000+6));
  await app.wait(250);
  for (let count = 50; count <= 6000; count += 50) {
    await app.press("id:walk");
    expect(app.texts()).toContain("done " + count);
    if (count % 500 === 0) await app.wait(250);
  }
  await app.press("id:walk");
  await app.waitFor("search ok");
  expect(app.texts()).toContain("search ok");
  await app.wait(250);
  console.log("BENCH_OK walk 6000");
}, 180000);
