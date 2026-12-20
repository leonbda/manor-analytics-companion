import { runBrowser } from "./browser.mjs";
import { exportCases } from "./export.mjs";

const samples = exportCases();
runBrowser("timber", ["total.valid","available.exception","total.numericString","available.recovered"]
  .map(name => samples.get(name).regions[0]), exercise);
function exercise([valid,failedAvailable,failedTotal,recovered]) {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  try {
    fresh = true;
    columnAlerts.timber = {lower:5};
    const town = {...valid, settled:true};
    liveRegions = [town];
    search.value = "Timber";
    search.dispatchEvent(new Event("input"));
    const select = mode => {
      stockMode.value = mode;
      stockMode.dispatchEvent(new Event("change"));
    };
    const verify = (count,group,alarm) => {
      const cell = document.querySelector('.value[data-metric="timber"]');
      check(cell?.querySelector(".number").textContent === String(count), "timber display " + count);
      check(cell.hasAttribute("data-alert") === alarm, "threshold " + count);
      check(regions[0][metrics.get("construction").index] === group, "construction " + group);
    };
    select("available");
    verify(0,3,true);
    select("total");
    verify(12,15,false);
    select("available");
    const show = data => {
      liveRegions = [{...data,settled:true},{...town,id:"second",name:"Second"}];
      renderLiveRegions();
      check(!stockMode.disabled && stockMode.value==="available","preserve mode");
      check(regions[1][metrics.get("timber").index]===0 && metricAlert(metrics.get("timber"),regions[1]).side==="low","healthy neighbour");
    };
    for (const data of [failedAvailable,{...town,available_resources:undefined},
        {...town,available_resources:{16:"8",17:3}}]) {
      show(data);
      verify("—",undefined,false);
      select("total");
      verify(12,15,false);
      select("available");
    }
    for (const data of [failedTotal,{...town,resources:undefined}]) {
      show(data);
      verify(0,3,true);
      select("total");
      verify("—",undefined,false);
      select("available");
    }
    show(recovered);
    verify(0,3,true);
    show(failedAvailable);
    document.body.dataset.result = "pass";
  } catch (error) { document.body.dataset.result = error.message; }
}
