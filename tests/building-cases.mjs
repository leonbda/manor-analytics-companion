import { execFileSync } from "node:child_process";
import { inspectBuildings } from "../dashboard/compatibility/buildings.mjs";

export const snapshots = execFileSync(process.execPath,[
  "dashboard/node_modules/fengari-node-cli/src/lua-cli.js","tests/lua/buildings.lua"
], {encoding:"utf8",cwd:new URL("../",import.meta.url)}).trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
export const cycles = snapshots.map(snapshot=>inspectBuildings(snapshot));
