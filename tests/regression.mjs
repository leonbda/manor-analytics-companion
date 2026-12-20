import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const browser = process.env.BROWSER_PATH;
const checks = [
  ["Node", process.execPath, ["--test", "*.test.mjs"], fileURLToPath(new URL("../dashboard/", import.meta.url))],
  ["Lua", process.execPath, ["dashboard/node_modules/fengari-node-cli/src/lua-cli.js", "dashboard/mine-export.test.lua"]],
  ...["timber", "choice", "regional", "buildings", "production", "diagnostics"].map(
    name => [name, process.execPath, [`tests/${name}-browser.mjs`]]
  ),
  ["Full browser", "powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass",
    "-File", "prototype/check-browser.ps1", ...(browser ? ["-BrowserPath", browser] : [])]]
];

const failures = [];
for (const [name, command, args, cwd = root] of checks) {
  console.log(`\nRunning ${name}`);
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) {
    failures.push(name);
    console.error(name, result.error ?? result.signal ?? `exit ${result.status}`);
  }
}
console.log(`Offline regression groups passed: ${checks.length - failures.length}/${checks.length}`);
if (failures.length) {
  console.error("Failed groups:", failures.join(", "));
  process.exitCode = 1;
}
