import { expect, open, test } from "nsh/test";

// Run with --target windows after scripts/perf.ps1 seeds the temporary app data
// directory with the synthetic visual fixture. Headless/default runs skip it.
test("visual stress screenshots", async () => {
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const app = await open("../App.tsx", { width: 1120, height: 800 });
  if (!app.texts().some((text) => text.startsWith("一个非常长的中文标题"))) {
    console.log("VISUAL skip: synthetic visual fixture was not seeded");
    return;
  }
  const shots = ".tools/bench/shots/";
  await app.screenshot(shots + "windows-default-long-title.png");
  expect(app.shows("id:backup")).toBe(true);
  expect(app.shows("id:next")).toBe(true);
  await app.setViewport(890, 660);
  await app.wait(350);
  await app.screenshot(shots + "windows-minimum-long-title.png");
  expect(app.shows("id:favorite")).toBe(true);
  expect(app.shows("id:backup")).toBe(true);
  await app.press("id:next");
  await app.screenshot(shots + "windows-minimum-code.png");
  await app.press("id:next");
  await app.screenshot(shots + "windows-minimum-table.png");
  await app.press("id:next");
  await app.screenshot(shots + "windows-minimum-long-body.png");
  await app.press("id:detail");
  await app.wait(350);
  await app.screenshot(shots + "windows-minimum-detail-top.png");
  expect(app.shows("id:close")).toBe(true);
  await app.scroll("id:detail-scroll", 420);
  await app.wait(350);
  await app.screenshot(shots + "windows-minimum-detail-scrolled.png");
  expect(app.shows("id:close")).toBe(true);
  await app.keyboard.press("escape");
  await app.wait(350);

  const compact = await open("../App.tsx", { width: 890, height: 660, uiScale: 1.5 });
  await compact.wait(350);
  await compact.screenshot(shots + "windows-minimum-ui-scale-150.png");
  expect(compact.shows("id:backup")).toBe(true);
  expect(compact.shows("id:favorite")).toBe(true);
  expect(compact.shows("id:next")).toBe(true);
}, 120000);
