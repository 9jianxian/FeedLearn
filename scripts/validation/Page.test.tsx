import { expect,open,test } from "nsh/test";
import { page,shots } from "../fixture";

// Isolated synthetic Windows view. The full Visual suite remains independent.
test("selected page in light and dark mode",async()=>{
  const app=await open("../App.tsx",{width:890,height:660});
  await app.setViewport(890,660);
  const sections:Record<string,string>={backup:"data",about:"about",storage:"space",images:"images"};
  const required:Record<string,string>={backup:"webdav",about:"event-log",storage:"clear-images",images:"manage-cache"};
  await app.waitFor("id:settings");
  await app.press("id:settings");
  for(const theme of ["light","dark"]){
    await app.waitFor("id:theme-dark");
    if(theme==="dark")await app.press("id:theme-dark");
    if(page==="reader") {
      await app.press("id:close");
      await app.waitFor("id:detail");
    }else if(sections[page]){
      await app.press("id:settings-"+sections[page]);
      await app.waitFor("id:"+required[page]);
    }
    await app.wait(350);
    expect(app.texts().length>2).toBe(true);
    await app.screenshot(shots+"windows-"+page+"-"+theme+".png");
    if(theme==="light"&&page!=="settings"){
      if(page!=="reader")await app.press("id:close");
      await app.press("id:settings");
    }
  }
  console.log("BENCH_OK page "+page);
},30000);
