import { runBrowser } from "./browser.mjs";
import { choiceCase } from "./export.mjs";

runBrowser("choice", choiceCase().snapshot, exercise);
function exercise(snapshot) {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  try {
    fresh = true;
    const town = snapshot.regions[0];
    town.settled = true;
    liveRegions = snapshot.regions = [town, {...town,id:"other",name:"Other"}];
    buildings = snapshot.buildings;
    const original = snapshot.map_sites;
    const update = sites => {
      readSites({...snapshot,map_sites:sites});
      renderLiveRegions();
    };
    const buttons = () => buildingTable.querySelectorAll("[data-choice]");
    update([null,{...original[0],choice_state:"READ_ERROR"},{...original[1],location:"other:0:0"},
      {...original[2],needs_choice:"animal"},...original.slice(5)]);
    check(buttons().length === 0,"suppress invalid alerts");
    update(original);
    check(buttons().length === 4, "four alert buttons");
    for (const [choice,count] of [["animal",2],["vegetable",1],["fruit",1],["backyard",1]]) {
      const button = buildingTable.querySelector('[data-choice="'+choice+'"]');
      check(button?.getClientRects().length && button.textContent === String(count) &&
        button.closest("td").nextElementSibling?.innerHTML === "", choice+" totals");
      button.click();
      const matches = [...plot.querySelectorAll(".match")];
      check(!choiceFilter.hidden && choiceFilter.textContent.includes("("+count+")") &&
        matches.length === count && matches.every(p => p.ariaLabel.includes(
          snapshot.map_sites.find(s=>s.needs_choice===choice).label)), choice+" highlight");
      if (choice !== "backyard") {
        choiceFilter.click();
        check(choiceFilter.hidden && !plot.querySelector(".match"), "clear filter");
        views[0].click();
      }
    }
    document.body.dataset.result = "pass";
  } catch (error) { document.body.dataset.result = error.message; }
}
