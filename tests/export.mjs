import { execFileSync } from "node:child_process";

export function exportCases(onRead = () => {}) {
  const output = execFileSync(process.execPath, [
    "dashboard/node_modules/fengari-node-cli/src/lua-cli.js", "tests/lua/timber.lua"
  ], { cwd: new URL("../", import.meta.url), encoding: "utf8" });
  return new Map(output.trim().split(/\r?\n/).map(line => {
    const [,mode,fault,trace,json] = /^(\w+) (\w+) (\w+) (.+)$/.exec(line);
    onRead(mode, fault, trace);
    return [mode + "." + fault, JSON.parse(json)];
  }));
}

export function choiceCase() {
  const lines = execFileSync(process.execPath, [
    "dashboard/node_modules/fengari-node-cli/src/lua-cli.js", "tests/lua/choice.lua"
  ], { cwd: new URL("../", import.meta.url), encoding: "utf8" }).trim().split(/\r?\n/);
  const snapshot = JSON.parse(lines.pop());
  const reads = Object.groupBy(lines.map(line => line.split("\t")), row => row[0]);
  return { snapshot, reads };
}
