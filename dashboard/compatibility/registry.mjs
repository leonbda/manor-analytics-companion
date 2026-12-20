const goods = {
  1: "wheatGrain",
  3: "hides",
  4: "leather",
  5: "wheatFlour",
  6: "tools",
  7: "woodenParts",
  9: "pelts",
  10: "shoes",
  11: "flax",
  12: "linen",
  13: "charcoal",
  14: "ironOre",
  15: "rubbleStone",
  16: "timber",
  17: "planks",
  18: "herbs",
  23: "wool",
  27: "roughStone",
  28: "ale",
  29: "malt",
  30: "fish",
  32: "eel",
  33: "ryeFlour",
  35: "ironSlab",
  45: "pears",
  46: "quinces",
  133: "spears",
  141: "honey",
  142: "wax",
  145: "salt",
  146: "clay",
  148: "yarn",
  149: "clothes",
  163: "gambesons",
  164: "mailArmor",
  165: "barley",
  170: "ryeBread",
  171: "berries",
  172: "wheatBread",
  176: "spices",
  177: "sidearms",
  178: "polearms",
  205: "warbows",
  206: "crossbows",
  216: "firewood",
  217: "wheatSheaves",
  220: "eggs",
  221: "milk",
  269: "rooftiles",
  270: "smallShields",
  271: "largeShields",
  273: "helmets",
  279: "mushrooms",
  283: "dressedStone",
  293: "plateArmor",
  296: "apples",
  298: "ryeSheaves",
  299: "ryeGrain",
  300: "dung",
  301: "fertilizer",
  317: "ironParts",
  320: "sausages",
  323: "smokedFish",
  325: "mead",
  326: "lebkuchen",
  327: "cider",
  329: "mortar",
  330: "smallGame",
  332: "mutton",
  333: "chevon",
  334: "pork",
  335: "beef",
  336: "chicken",
  337: "carrots",
  338: "cabbages",
  339: "beetroots",
  348: "cheese",
  349: "oats",
  350: "oatSheaves",
  351: "animalFeed"
};
const metricReaders = [
  ["foodMonths","supplies_food","months",false],
  ["fuelMonths","supplies_wood","months",false],
  ["approval","Approval","approval",false],
  ["order","publicOrder","public order",false],
  ["wealth","regionalWealth","currency",false],
  ["population","getNumTotalPopulation","people",true],
  ["homeless","getNumHomelessFamilies","families",true],
  ["unassigned","getNumUnassignedFamilies","families",true],
  ["assigned","getTotalNumAssignedFamilies","families",true],
  ["plotsConstructed","getNumBurgagePlots(3)","plots",true],
  ["monthlyMigration","GetMonthlyPopChange","people per month",true],
  ["livestock","getTotalLivestockCount","animals",true],
  ["stableCapacity","getTotalStableSpace","slots",true],
  ["pastureCapacity","getTotalPastureSpace","slots",true],
  ["chickens","GetTotalLivestockCountOfType(9)","animals",true],
  ["sheep","GetTotalLivestockCountOfType(10)","animals",true],
  ["lambs","GetTotalLivestockCountOfType(11)","animals",true],
  ["oxen","GetTotalLivestockCountOfType(12)","animals",true],
  ["oxenUnassigned","getNumUnassignedLivestockOfType(234)","animals",true],
  ["goats","GetTotalLivestockCountOfType(13)","animals",true],
  ["hounds","GetTotalLivestockCountOfType(14)","animals",true],
  ["horses","GetTotalLivestockCountOfType(15)","animals",true],
  ["horsesUnassigned","getNumUnassignedLivestockOfType(98)","animals",true],
  ["mules","GetTotalLivestockCountOfType(16)","animals",true],
  ["mulesUnassigned","getNumUnassignedLivestockOfType(306)","animals",true],
  ["pigs","GetTotalLivestockCountOfType(19)","animals",true],
  ["cattle","GetTotalLivestockCountOfType(21)","animals",true],
  ["calves","GetTotalLivestockCountOfType(22)","animals",true],
  ["housing","getAvailableLivingSpace().constructed","living spaces",true],
  ["plotsInConstruction","getAvailableLivingSpace().unconstructed","plots",true],
  ["plotsOccupied","getNumOccupiedPlots()","plots",true],
  ["plotsOccupied1","getNumOccupiedPlots → lvl1","plots",true],
  ["familiesLevel1","getNumFamiliesOfLv(1)","families",true],
  ["maleResidents1","getNumResidentsOfRoleAndLv (roles 0+2, level 1)","people",true],
  ["femaleResidents1","getNumResidentsOfRoleAndLv (roles 1+3, level 1)","people",true],
  ["plotsOccupied2","getNumOccupiedPlots → lvl2","plots",true],
  ["familiesLevel2","getNumFamiliesOfLv(2)","families",true],
  ["maleResidents2","getNumResidentsOfRoleAndLv (roles 0+2, level 2)","people",true],
  ["femaleResidents2","getNumResidentsOfRoleAndLv (roles 1+3, level 2)","people",true],
  ["plotsOccupied3","getNumOccupiedPlots → lvl3","plots",true],
  ["familiesLevel3","getNumFamiliesOfLv(3)","families",true],
  ["maleResidents3","getNumResidentsOfRoleAndLv (roles 0+2, level 3)","people",true],
  ["femaleResidents3","getNumResidentsOfRoleAndLv (roles 1+3, level 3)","people",true],
  ["plotsOccupied4","getNumOccupiedPlots → lvl4","plots",true],
  ["familiesLevel4","getNumFamiliesOfLv(4)","families",true],
  ["maleResidents4","getNumResidentsOfRoleAndLv (roles 0+2, level 4)","people",true],
  ["femaleResidents4","getNumResidentsOfRoleAndLv (roles 1+3, level 4)","people",true]
];

export const regionalMetrics = metricReaders.map(([key,reader,unit,settledOnly]) => ({
  id: "MET."+key, key, reader, unit, settledOnly, name:key,
  path:"regions[].metrics."+key, type:"finite number", refreshSeconds:2,
  expectedWhen:settledOnly ? "settled player region" : "live player region",
  missingKey:"unknown", consumers:[key,"regional summary"],
  onFailure:"Skip the value and dependent calculations"
}));

export const signals = Object.entries(goods).flatMap(([key,name]) =>
  ["total", "available"].map(mode => {
    const available = mode === "available";
    const map = available ? "available_resources" : "resources";
    return {
      id: `RES.${key}.${mode}`, name, mode, map, key,
      reader: `getStockOfGood(${key},${available},false)`,
      path: `regions[].${map}.${key}`, type: "integer", unit: "goods",
      expectedWhen: "live player region", refreshSeconds: 2,
      missingKey: "zero_if_map_valid",
      consumers: [name, "resource totals", "resource alerts"],
      onFailure: "Exclude affected value from totals and alerts"
    };
  }));

export const choice = {
  id: "MAP.choice", name: "Backyard choice", reader: "Extensions, hasUpgrade",
  path: "map_sites[].needs_choice", type: "string", unit: "choice per plot",
  expectedWhen: "completed plot awaiting a choice", refreshSeconds: 2,
  missingKey: "unknown_without_source", consumers: ["building_alerts", "map_filter"],
  onFailure: "Exclude unverified plots from choice alerts and highlights",
  labels: new Map([
    ["Available Backyard","backyard"], ["Animal Pen","animal"],
    ["Vegetable Garden","vegetable"], ["Orchard","fruit"]
  ])
};
export const buildingSignals = [
  ["site","GetType, Region, K2_GetActorLocation","kind or job and region coordinates","site","building list and map"],
  ["staff","getNumActiveWorkerFamilies, getMaxWorkerFamilies, pause and seasonal flags","nonnegative workers, positive capacity and boolean flags","active families","staffing alerts"],
  ["animal","hasUpgrade(11), getMaxOxen, activeOxen, getLivestockWorkerRole","slot counts and role 12, 15 or 16","animals","animal alerts"],
  ["artisan","artisanJob, assignedFamilyIDs, pause and seasonal flags","assigned count and boolean flags","assigned families","workshop alerts"],
  ["recipes","GetActiveRecipes","array of nonnegative integer IDs","recipe IDs","workshop alerts"]
].map(([key,reader,type,unit,consumer]) => ({
  id:"BLD."+key, key, name:key, reader, type, unit, path:"buildings[]",
  expectedWhen:key==="site" ? "tracked building" : ["artisan","recipes"].includes(key) ? "workshop" : "workplace",
  refreshSeconds:2, missingKey:"unknown", consumers:[consumer], onFailure:"Withhold affected "+consumer
}));
export const productionSignals = [
  ["PROD.log","ProductionTrackerComponent, getProductionLimit","buildings[]","dated positive output and optional limits","days and goods","repeat observation of a producer","output alerts"],
  ["MINE.work","GetMaintenanceStatus, assignedFamilyIDs, Tasks[].Type","buildings[]","maintenance 0–3 and optional task IDs","status and tasks","operating mine","mine detail"],
  ["MINE.event","IsRubble, typeBeforeChange, onFire","mine_collapses[]","unique collapse ID and valid mine location and phase","event","live world","mine journal"]
].map(([id,reader,path,type,unit,expectedWhen,consumer])=>({
  id,name:id,reader,path,type,unit,expectedWhen,refreshSeconds:id==="PROD.log"?10:2,
  missingKey:"unknown",consumers:[consumer],onFailure:"Withhold affected "+consumer
}));
export const contextSignals = [
  ["SYS.freshness","updated_at","export within eight seconds","live values and alerts"],
  ["REG.identity","regions[]","unique region IDs and names","history matching"],
  ["MAP.label","map_sites[]","region, type, label and integer coordinates","map pins and plot alerts"],
  ["MAP.shape","outline, yaw","polygon and optional rotation within 360 degrees","plot outlines and plans"],
  ["MAP.roads","roads[]","lines with at least two XY points","road overlay"],
  ["SAVE.clock","calendar","session, date and elapsed days","daily samples"],
  ["SAVE.identity","calendar.loaded_save","consistent session and unique matching checkpoint","save continuity"],
  ["SAVE.file","save pairs","readable paired files","save indexing"],
  ["SAVE.history","checkpoint regions","dated resource maps on the selected branch","resource charts"],
  ["HIST.samples","samples","current session and day","live metric charts"]
].map(([id,path,type,consumer])=>({
  id,name:id,path,reader:path,type,unit:"check",expectedWhen:"live world",refreshSeconds:id==="MAP.roads"?10:2,
  missingKey:"unknown",consumers:[consumer],onFailure:"Check "+consumer
}));
export const registry = [...contextSignals, ...signals, ...regionalMetrics, choice, ...buildingSignals, ...productionSignals];
