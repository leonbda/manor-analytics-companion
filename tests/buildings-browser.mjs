import { runBrowser } from "./browser.mjs";
import { cycles } from "./building-cases.mjs";

runBrowser("buildings", cycles.map(c=>c.clean), function exercise([initial,failed,recovered]) {
  const check = (ok,note) => { if (!ok) throw Error(note); };
  try {
    fresh = true;
    liveRegions = [{id:"Fixture",name:"Town",settled:true,resources:{},available_resources:{}}];
    function show(rows) {
      buildings = rows;
      renderLiveRegions();
    }
    function searchFor(query) {
      buildingSearch.value = query;
      buildingSearch.dispatchEvent(new Event("input"));
    }
    show(initial);
    const vacant = () => buildingTable.querySelectorAll(".issue.vacant").length;
    check(vacant()===1,"baseline");
    show(failed);
    searchFor("Windmill");
    check(vacant()===1 && buildingTable.innerText.includes("Staffing unavailable"),"isolated failure");
    check(buildingSearch.getClientRects().length,"visible search");
    show(recovered);
    check(vacant()===2 && !buildingTable.innerText.includes("Staffing unavailable"),"recovery");
    searchFor("Fishmonger");
    check(buildingTable.querySelector('[data-job="74"]')?.getClientRects().length,"shop count");
    searchFor("");
    show(failed);
    const toggle = buildingTable.querySelector('[data-fold="unknown"]');
    toggle.click();
    check(buildingTable.querySelector('[data-fold="unknown"]').ariaExpanded==="false","collapse");
    buildingTable.querySelector('[data-fold="unknown"]').click();
    document.body.dataset.result = "pass";
  } catch (error) { document.body.dataset.result = error.message; }
});
