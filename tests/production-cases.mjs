import { execFileSync } from "node:child_process";
import { inspectProduction } from "../dashboard/compatibility/production.mjs";
import { inspectBuildings } from "../dashboard/compatibility/buildings.mjs";
import { facilityAlert, producerOutput } from "../dashboard/archive.mjs";
import { mineAlert } from "../dashboard/mines.mjs";

export const snapshots = execFileSync(process.execPath,[
  "dashboard/node_modules/fengari-node-cli/src/lua-cli.js","tests/lua/production.lua"
], {encoding:"utf8",cwd:new URL("../",import.meta.url)}).trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));

export function display(snapshot) {
  const {clean,events} = inspectProduction({...snapshot,buildings:inspectBuildings(snapshot).clean});
  const region = snapshot.regions[0], elapsed = snapshot.calendar.elapsed;
  for (const b of clean) Object.assign(b,b.kind===52 ? mineAlert(b,region,elapsed) :
    facilityAlert(b,region,producerOutput(b,elapsed)));
  return {buildings:clean,events};
}
