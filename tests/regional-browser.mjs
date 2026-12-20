import { runBrowser } from "./browser.mjs";

runBrowser("regional", null, function exercise() {
  try {
    fresh = true;
    search.value = "Regional Wealth";
    search.dispatchEvent(new Event("input"));
    columnAlerts.wealth = {lower:5};
    function show(metrics, expected) {
      liveRegions = [metrics,{wealth:0}].map((metrics,i) => ({
        id:String(i), name:i ? "Second" : "First", settled:true, metrics,
        resources:{}, available_resources:{}
      }));
      renderLiveRegions();
      const cells = [...document.querySelectorAll('.value[data-metric="wealth"]')];
      const values = cells.map(cell => cell.querySelector(".number").textContent);
      if (values.join() !== expected+",0" || cells[0].hasAttribute("data-alert") !== (expected==="0")
        || !cells[1].hasAttribute("data-alert")) throw Error("wealth "+values+" expected "+expected);
    }
    show({wealth:10},"10");
    show(null,"—");
    show({wealth:"0"},"—");
    show({wealth:0},"0");
    show({},"—");
    document.body.dataset.result = "pass";
  } catch (error) { document.body.dataset.result = error.message; }
});
