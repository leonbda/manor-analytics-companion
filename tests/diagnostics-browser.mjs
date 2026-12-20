import { runBrowser } from "./browser.mjs";
import { summary } from "../dashboard/compatibility/summary.mjs";

const data={schema_version:2,status:"live",updated_at:new Date().toISOString(),
  regions:[{id:"private",name:"Private town",settled:false,metrics:{foodMonths:2,fuelMonths:0,approval:90,order:95,wealth:0},
    resources:{},available_resources:{}}],map_sites:[],buildings:[],mine_collapses:[],roads:[[[0,0],[1,1]]],
  calendar:{session:"private-session",day:1,year:1,elapsed:0}};
const broken={...data,roads:[[[0,0],["private",1]]]};
runBrowser("diagnostics",[summary(),summary(data),summary(broken,[{id:"SAVE.identity",status:"BLOCKED"}])],
  async function exercise(reports) {
    const get=id=>document.getElementById("diag-"+id);
    const check=(ok,message)=>{if(!ok) throw Error(message)};
    try {
      let next=0, copied="";
      window.fetch=async url=>{
        check(url==="/api/diagnostics","local route");
        const report=reports[next++];
        return {ok:!!report,json:async()=>report};
      };
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{copied=text;}}});
      const run=async id=>{
        get(id).click();
        for(let i=0;i<10 && get("run").disabled;i++) await Promise.resolve();
      };
      await run("launch");
      check(get("state").innerText==="Waiting for game","waiting");
      await run("run");
      check(get("state").innerText==="Untested version","build");
      await run("run");
      check(get("state").innerText==="Partial compatibility","partial");
      get("details").open=true;
      get("copy").click();
      await Promise.resolve();
      check(copied===reports[2].report && !copied.includes("private") && copied.includes("SAVE.identity"),"copy");
      check(get("feedback").innerText==="Report copied.","feedback");
      await run("run");
      check(get("copy").disabled && get("preview").value==="","clear failed request");
      get("close").click();
      check(!document.querySelector("#diagnostics").open,"close");

      next=2;
      await run("launch");
      check(get("copy").getBoundingClientRect().bottom<=innerHeight && get("run").getClientRects().length,"visible controls");
      document.body.dataset.result="pass";
    } catch(error) { document.body.dataset.result=error.message; }
});
