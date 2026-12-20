import { contextRows } from "./context.mjs";
import { inspectProduction } from "./production.mjs";
import { inspectBuildings } from "./buildings.mjs";
import { signals, regionalMetrics, choice } from "./registry.mjs";

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const kind = value => value === null ? "null" : Array.isArray(value) ? "array" : typeof value;

export function validateCount(value) {
  if (value === undefined) return { status: "MISSING", actual: "absent" };
  if (typeof value !== "number") return { status: "INVALID_TYPE", actual: kind(value) };
  if (!Number.isSafeInteger(value)) return { status: "INVALID_VALUE", actual: "unsafe or fractional number" };
  return { status: "OK", value };
}

function inspect(region, signal) {
  if (signal.settledOnly && region.settled !== true)
    return {status:region.settled === false ? "NOT_APPLICABLE" : "BLOCKED"};
  const reason = !signal.mode ? region.metric_errors?.[signal.key]
    : signal.key === "16" ? region.timber_errors?.[signal.mode]
    : region.stock_errors?.[signal.key+"."+signal.mode];
  if (reason !== undefined) return {
    status: ["READ_ERROR","MISSING","INVALID_TYPE","INVALID_VALUE"].includes(reason) ? reason : "INVALID_VALUE",
    actual: "source failure"
  };
  if (!signal.mode) {
    const metrics = region.metrics;
    if (metrics === undefined) return {status:"MISSING",actual:"absent metrics"};
    if (!object(metrics)) return {status:"INVALID_TYPE",actual:kind(metrics)};
    const value = metrics[signal.key];
    if (value === undefined) return {status:"MISSING",actual:"absent"};
    if (typeof value !== "number") return {status:"INVALID_TYPE",actual:kind(value)};
    return Number.isFinite(value) ? {status:"OK",value} : {status:"INVALID_VALUE"};
  }
  const map = region[signal.map];
  if (!object(map)) return {
    status: map === undefined ? "MISSING" : "INVALID_TYPE",
    path: "regions[]." + signal.map, expected: "object", actual: kind(map)
  };
  if (!Object.hasOwn(map, signal.key) && signal.missingKey === "zero_if_map_valid")
    return { status: "OK", value: 0 };
  return validateCount(map[signal.key]);
}

export function diagnose(snapshot) {
  if (!object(snapshot) || snapshot.schema_version !== 2)
    return [{ id: "SYS.export", status: "BLOCKED", actual: "unsupported snapshot" }];
  if (snapshot.status === "waiting") return [{ id: "SYS.world", status: "NOT_TESTED" }];
  if (snapshot.status === "read_error") return [{ id: "SYS.export", status: "READ_ERROR" }];
  if (snapshot.status !== "live" || !Array.isArray(snapshot.regions) || !snapshot.regions.length)
    return [{ id: "SYS.export", status: "INVALID_VALUE", actual: "invalid live snapshot" }];
  return snapshot.regions.flatMap((region, index) => !object(region)
    ? [{ id: "REG.identity", region: index, status: "INVALID_TYPE", actual: kind(region) }]
    : [...signals,...regionalMetrics].map(signal => ({
        id: signal.id, region: index, path: signal.path, expected: signal.type,
        ...inspect(region, signal)
      }))).concat(inspectSites(snapshot),inspectBuildings(snapshot).rows,inspectProduction(snapshot).rows,contextRows(snapshot));
}

function inspectSites(snapshot) {
  const sites = snapshot.map_sites;
  if (!Array.isArray(sites)) return [{
    id: choice.id, path: "map_sites", expected: "array", actual: kind(sites),
    status: sites === undefined ? "MISSING" : "INVALID_TYPE"
  }];
  return sites.map((site, index) => {
    const path = "map_sites[" + index + "]";
    const row = { id: choice.id, path };
    if (!object(site)) return {...row, status:"INVALID_TYPE", expected:"object", actual:kind(site)};
    const value = site.needs_choice;
    const plot = [3,8,60,484].includes(site.kind);
    if (!Number.isSafeInteger(site.kind) || (plot && typeof site.label !== "string"))
      return {...row, status:"BLOCKED", expected:"site kind and plot label"};
    if (!plot && value === undefined) return {...row, status:"NOT_APPLICABLE"};
    const prefix = "Burgage Plot · ";
    const expected = plot && site.label.startsWith(prefix) && choice.labels.get(site.label.slice(prefix.length));
    row.path += ".needs_choice";
    if (site.choice_state !== undefined) {
      const state = site.choice_state;
      if (!plot || value !== undefined || expected === "backyard") return {...row,status:"INVALID_VALUE"};
      if (state === "selected" && expected) return {...row,status:"OK",value:"selected"};
      if (["READ_ERROR","MISSING","INVALID_TYPE","NOT_APPLICABLE","NOT_TESTED"].includes(state))
        return {...row,status:state};
      return {...row,status:"INVALID_VALUE"};
    }
    if (value === undefined) {
      if (expected === "backyard") return {...row, status:"MISSING", expected};
      return {...row, status:"NOT_TESTED", expected:"source evidence"};
    }
    if (typeof value !== "string") return {...row, status:"INVALID_TYPE", expected:"string", actual:kind(value)};
    if (!expected || expected !== value) return {...row, status:"INVALID_VALUE", expected:expected || "absent"};
    const region = snapshot.regions.findIndex(r => typeof r?.id === "string" && r.id === site.region_id);
    const pos = typeof site.location === "string" && /^([^:]+):-?\d+:-?\d+$/.exec(site.location);
    if (region < 0 || !pos || pos[1] !== site.region_id)
      return {...row, status:"BLOCKED", expected:"matching region and location"};
    return {...row, region, status:"OK", value};
  });
}

// Raw calls are available in the synthetic harness only. A missing JSON
// property alone cannot establish that a player completed the choice.
export function inspectUpgrades(reads) {
  for (const [index, raw] of reads.entries()) {
    if (raw === "error") return {status:"READ_ERROR"};
    if (raw === "nil") return {status:"MISSING"};
    if (raw !== "true" && raw !== "false") return {status:"INVALID_TYPE"};
    if (!index && raw === "false") return {status:"NOT_APPLICABLE"};
    if (index && raw === "true") return {status:"OK", value:"selected"};
  }
  return {status:"NOT_TESTED"};
}
