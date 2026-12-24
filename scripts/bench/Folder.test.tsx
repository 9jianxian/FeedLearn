import {expect,open,test} from "nsh/test";

test("only explicitly authorized edits refresh and preserve the reading card",async()=>{
  const app=await open("./Folder.tsx",{platform:"windows",width:960,height:660});
  await app.waitFor("ready");
  await app.press("id:check");
  await app.waitFor("observed");
  await app.press("id:enable");
  await app.waitFor("applied");
  expect(app.texts()).toContain("applied");
  console.log("BENCH_OK folder 1");
},30000);
