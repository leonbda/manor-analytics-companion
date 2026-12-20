import { buildingSignals } from "./registry.mjs";

const natural = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => natural(n) && n > 0;
const fields = {
  staff:["workers","capacity","paused","seasonal"],
  animal:["animals","animal_capacity","animal_role","plough"],
  artisan:["workers","paused","seasonal"],
  recipes:["recipes"]
};

function check(b,key) {
  if (b[key+"_error"] !== undefined) return "READ_ERROR";
  if (key === "animal") {
    if (b.kind === 69 && b.plough === false) return "NOT_APPLICABLE";
    if (b.kind === 69 && b.plough !== true) return b.plough === undefined ? "MISSING" : "INVALID_TYPE";
    if (b.animal_capacity === 0 && b.animals === undefined && b.animal_role === undefined) return "NOT_APPLICABLE";
    if (b.animal_capacity === undefined && b.animals === undefined && b.animal_role === undefined) return "NOT_TESTED";
  }
  const required = key === "animal" ? fields.animal.slice(0,3) : fields[key];
  if (required.some(k=>b[k] === undefined)) return "MISSING";
  if (key === "recipes") {
    if (!Array.isArray(b.recipes)) return "INVALID_TYPE";
    return b.recipes.every(natural) ? "OK" : "INVALID_VALUE";
  }
  if (required.some(k=>typeof b[k] !== (["seasonal","paused"].includes(k) ? "boolean" : "number")))
    return "INVALID_TYPE";
  if (key === "animal")
    return natural(b.animals) && positive(b.animal_capacity) && [12,15,16].includes(b.animal_role) ? "OK" : "INVALID_VALUE";
  return natural(b.workers) && (key === "artisan" || positive(b.capacity)) ? "OK" : "INVALID_VALUE";
}

export function eligibleWorkshop(b) {
  return check(b,"artisan")==="OK" && check(b,"recipes")==="OK" &&
    b.workers>0 && !b.seasonal && !b.paused && b.recipes.length>0;
}

// Diagnose the raw snapshot and independently prepare safe rows for the archive and UI.
export function inspectBuildings({buildings,regions,building_read_errors}) {
  const rows = [], clean = [];
  if (!Array.isArray(buildings)) return {clean:undefined,rows:[{id:"BLD.site",path:"buildings",
    status:buildings===undefined?"MISSING":"INVALID_TYPE",expected:"array"}]};
  if (building_read_errors !== undefined && building_read_errors !== 0)
    rows.push({id:"BLD.site",path:"building_read_errors",status:positive(building_read_errors)?"READ_ERROR":"INVALID_VALUE"});
  const towns = new Map(regions.map((r,i)=>[r?.id,i]));
  const locations = new Set(), duplicates = new Set();
  for (const b of buildings) {
    if (locations.has(b?.location)) duplicates.add(b?.location);
    locations.add(b?.location);
  }
  for (const [i,b] of buildings.entries()) {
    const path = "buildings["+i+"]";
    const region = towns.get(b?.region_id);
    const site = {id:"BLD.site",path,region,expected:buildingSignals[0].type};
    if (!b || typeof b!=="object" || Array.isArray(b)) {
      rows.push({...site,status:"INVALID_TYPE"});
      continue;
    }
    const workshop = b.job !== undefined;
    if (region===undefined || typeof b.region_id!=="string" || !b.region_id ||
        (workshop ? b.kind!==undefined || !positive(b.job) : !positive(b.kind))) {
      rows.push({...site,status:"BLOCKED"});
      continue;
    }
    const pos = typeof b.location==="string" && /^([^:]+):(-?\d+):(-?\d+)$/.exec(b.location);
    const valid = pos && pos[1]===b.region_id && pos.slice(2).every(n=>Number.isSafeInteger(Number(n))) && !duplicates.has(b.location);
    rows.push({...site,status:valid?"OK":b.location===undefined?"MISSING":"INVALID_VALUE"});
    const safe = {...b};
    if (workshop && !valid && (building_read_errors !== undefined ||
        ["workers","paused","seasonal","recipes"].some(k=>Object.hasOwn(b,k))))
      safe.site_error = "MISSING";
    if (!valid && b.location !== undefined) {
      delete safe.location;
      safe.site_error = "INVALID_VALUE";
    }
    for (const key of workshop ? ["artisan","recipes"] : ["staff","animal"]) {
      const status = check(b,key);
      const signal = buildingSignals.find(s=>s.key===key);
      rows.push({id:signal.id,path,region,status,expected:signal.type});
      if (key==="animal" && status==="NOT_APPLICABLE" && b.plough===false) {
        delete safe.animals;
        delete safe.animal_capacity;
        delete safe.animal_role;
      }
      if (status!=="OK" && status!=="NOT_APPLICABLE") {
        for (const field of fields[key]) delete safe[field];
        if (key === "staff") delete safe.idle_days;
      }
    }
    clean.push(safe);
  }
  return {rows,clean};
}
