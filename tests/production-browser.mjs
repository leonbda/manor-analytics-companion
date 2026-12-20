import { runBrowser } from "./browser.mjs";
import { snapshots, display } from "./production-cases.mjs";

runBrowser("production",snapshots.map(display),function exercise(cycles) {
  try {
    fresh=true;
    liveRegions=[{id:"Fixture",name:"Town",settled:true,resources:{},available_resources:{}}];
    function show(i,count) {
      buildings=cycles[i].buildings;
      mineEvents=cycles[i].events;
      renderLiveRegions();
      const found=buildingTable.querySelectorAll(".issue.idle").length;
      if(found!==count) throw Error("cycle "+i+" got "+found);
    }
    show(0,0);
    show(1,3);
    show(2,1);
    show(3,3);
    show(4,2);
    if(!buildingTable.innerText.includes("Rubble")) throw Error("rubble");
    show(5,2);
    if(!buildingTable.innerText.includes("Rebuilding")) throw Error("rebuilding");
    show(6,2);
    show(7,3);
    if(buildingTable.innerText.includes("Mine collapsed")) throw Error("stale collapse");
    show(5,2);
    document.body.dataset.result="pass";
  } catch(error) { document.body.dataset.result=error.message; }
});
