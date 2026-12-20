import { processes, workshopProducts } from "../history.mjs";
import { productionSignals } from "./registry.mjs";

const natural = value => Number.isSafeInteger(value) && value>=0;
const object = value => value !== null && typeof value==="object" && !Array.isArray(value);
const mine = b => b.kind===7 || b.kind===52;
const good = key => /^[1-9]\d{0,2}$/.test(key) && +key<=511 && ![257,261].includes(+key);

export function productionStatus(b,elapsed) {
  if (b.production_error!==undefined) return "READ_ERROR";
  if (b.production_state!==undefined) {
    if (b.production_days!==undefined || b.last_produced!==undefined || b.output_item!==undefined ||
        b.output_limit!==undefined || b.output_limits!==undefined) return "INVALID_VALUE";
    if (b.production_state==="waiting") return "NOT_TESTED";
    return b.production_state==="empty" && mine(b) ? "NOT_APPLICABLE" : "INVALID_VALUE";
  }
  if (mine(b)) {
    if (b.last_produced===undefined && b.output_item===undefined && b.output_limit===undefined) return "MISSING";
    if (!natural(b.last_produced) || ![14,145,146].includes(b.output_item) ||
        (b.output_limit!==undefined && !natural(b.output_limit))) return "INVALID_VALUE";
    if (!natural(elapsed)) return "BLOCKED";
    return b.last_produced<=elapsed ? "OK" : "INVALID_VALUE";
  }
  if (b.production_days===undefined) return b.output_limits===undefined ? "MISSING" : "INVALID_VALUE";
  if (!object(b.production_days) || (b.output_limits!==undefined && !object(b.output_limits))) return "INVALID_TYPE";
  if (!natural(elapsed)) return "BLOCKED";
  for (const [id,day] of Object.entries(b.production_days)) {
    if (!good(id) || !natural(day) || day>elapsed || (b.kind===20 && day===0)) return "INVALID_VALUE";
  }
  for (const [id,limit] of Object.entries(b.output_limits ?? {}))
    if (!good(id) || !natural(limit)) return "INVALID_VALUE";
  return "OK";
}

function eventStatus(event,regions) {
  if (!object(event)) return "INVALID_TYPE";
  if (typeof event.id!=="string" || !event.id || typeof event.region_id!=="string" ||
      !regions.has(event.region_id)) return "BLOCKED";
  // Older exports identified only the town.
  if (event.location===undefined && event.phase===undefined && event.kind===undefined) return "NOT_TESTED";
  const pos = typeof event.location==="string" && /^([^:]+):(-?\d+):(-?\d+)$/.exec(event.location);
  return pos && pos[1]===event.region_id && pos.slice(2).every(n=>Number.isSafeInteger(+n)) &&
    mine(event) && ["rubble","rebuilding"].includes(event.phase) ? "OK" : "INVALID_VALUE";
}

export function inspectProduction(snapshot) {
  const regions = new Map(snapshot.regions.map((r,i)=>[r?.id,i]));
  const rows = [], events = [];
  function record(signal,path,status,region) {
    const {id,type} = productionSignals[signal];
    rows.push({id,path,status,region,expected:type});
  }
  const buildings = Array.isArray(snapshot.buildings) ? snapshot.buildings : [];
  const clean = buildings.map((b,i)=>{
    if (!object(b)) return b;
    const safe = {...b}, path = "buildings["+i+"]", region = regions.get(b.region_id);
    if (Object.hasOwn(processes,b.kind) || Object.hasOwn(workshopProducts,b.job)) {
      const status = productionStatus(b,snapshot.calendar?.elapsed);
      record(0,path,status,region);
      if (status!=="OK") {
        for (const key of ["idle_days","live_output","output_source","stocked"]) delete safe[key];
      }
    }
    if (mine(b)) {
      let status = "OK";
      if (b.maintenance_error!==undefined || !natural(b.maintenance) || b.maintenance>3) {
        status = b.maintenance===undefined ? "MISSING" : "INVALID_VALUE";
        delete safe.maintenance;
      }
      if (b.tasks_error!==undefined || (b.tasks!==undefined && (!Array.isArray(b.tasks) || !b.tasks.every(natural)))) {
        status = "INVALID_VALUE";
        delete safe.tasks;
      }
      if (b.tasks_error!==undefined || b.maintenance_error!==undefined) status="READ_ERROR";
      record(1,path,status,region);
    }
    return safe;
  });
  const list = snapshot.mine_collapses;
  if (!Array.isArray(list)) record(2,"mine_collapses",list===undefined?"MISSING":"INVALID_TYPE");
  else {
    const ids = new Set(), locations = new Set();
    for (const [i,event] of list.entries()) {
      let status = eventStatus(event,regions);
      if (status==="OK" || status==="NOT_TESTED") {
        if (ids.has(event.id) || (event.location && locations.has(event.location))) status="INVALID_VALUE";
        else {
          events.push(event);
          ids.add(event.id);
          locations.add(event.location);
        }
      }
      record(2,"mine_collapses["+i+"]",status,regions.get(event?.region_id));
    }
  }
  return {rows,events,clean};
}
