import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

export function runBrowser(name, snapshot, exercise) {
  const browser = [process.env.BROWSER_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(path => path && existsSync(path));
  assert.ok(browser, "Set BROWSER_PATH to Chrome or Edge");
  mkdirSync(".work", {recursive:true});
  const dir = mkdtempSync(resolve(".work/"+name+"-"));
  const file = resolve(dir,"fixture.html");
  const html = readFileSync("prototype/index.html","utf8")
    .replace(/const liveMode = .*?;/,"const liveMode = true;")
    .replace("      poll();", () => `      (${exercise})(${JSON.stringify(snapshot)});`);
  writeFileSync(file,html);
  const options = ["--headless","--disable-gpu","--no-first-run","--window-size=1440,900",
    "--user-data-dir="+resolve(dir,"profile")];
  const run = action => execFileSync(browser,[...options,action,pathToFileURL(file).href],
    {encoding:"utf8",stdio:["ignore","pipe","ignore"],timeout:30000,maxBuffer:5000000});
  const result = run("--dump-dom").match(/data-result="([^"]*)"/)?.[1];
  assert.equal(result,"pass");
  run("--screenshot="+resolve(dir,name+".png"));
  console.log(name+" browser checks passed",dir);
}
