import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { diagnose } from "./compatibility/validate.mjs";
import { regionalMetrics, signals } from "./compatibility/registry.mjs";

const snapshot = regions => ({schema_version:2,status:"live",regions,map_sites:[],buildings:[]});
test("registry covers dashboard stock IDs in both modes and 47 regional metrics", () => {
  const html = readFileSync(new URL("../prototype/index.html",import.meta.url),"utf8");
  const ids = html.match(/const stockIds = {([^}]+)}/)[1];
  const pairs = [...ids.matchAll(/(\w+):\s*(\d+)/g)];
  assert.equal(pairs.length,80);
  assert.equal(signals.length,160);
  for (const [,name,key] of pairs)
    assert.deepEqual(signals.filter(s=>s.key===key && s.name===name).map(s=>s.mode),["total","available"]);
  assert.equal(new Set(regionalMetrics.map(s=>s.key)).size,47);
});

test("every regional signal isolates malformed values and recovers", () => {
  const valid = {settled:true,metrics:Object.fromEntries(regionalMetrics.map(s=>[s.key,0])),
    resources:{},available_resources:{}};
  const check = (region,status) => {
    const rows = diagnose(snapshot([region,valid])).filter(r=>/^(MET|RES)\./.test(r.id));
    assert.equal(rows.length,414);
    assert.ok(rows.slice(207).every(r=>r.status==="OK" && r.value===0));
    assert.ok(rows.slice(0,207).every(r=>r.status===status));
  };
  check(valid,"OK");
  check({settled:true},"MISSING");
  check({settled:true,metrics:null,resources:[],available_resources:false},"INVALID_TYPE");
  for (const signal of [...signals,...regionalMetrics]) {
    const town = structuredClone(valid);
    const map = town[signal.map ?? "metrics"];
    for (const [value,status] of [["0","INVALID_TYPE"],[Infinity,"INVALID_VALUE"],[0,"OK"]]) {
      map[signal.key] = value;
      const rows = diagnose(snapshot([town])).filter(r=>/^(MET|RES)\./.test(r.id));
      assert.deepEqual(rows.filter(r=>r.status!=="OK").map(r=>[r.id,r.status]),
        status==="OK" ? [] : [[signal.id,status]]);
    }
  }
});

test("five base fields remain applicable without a settlement", () => {
  for (const [settled,status] of [[false,"NOT_APPLICABLE"],[undefined,"BLOCKED"],["true","BLOCKED"]]) {
    const rows = diagnose(snapshot([{settled}])).filter(r=>r.id.startsWith("MET."));
    assert.equal(rows.filter(r=>r.status===status).length,42);
    assert.equal(rows.filter(r=>r.status==="MISSING").length,5);
  }
});

test("Lua isolates role operands, stock modes and field failures across cycles", () => {
  const lines = execFileSync(process.execPath,["dashboard/node_modules/fengari-node-cli/src/lua-cli.js",
    "tests/lua/regional.lua"],{cwd:new URL("../",import.meta.url),encoding:"utf8"}).trim().split(/\r?\n/);
  assert.equal(lines.length,5);
  lines.forEach((line,i)=>{
    const data = JSON.parse(line);
    const rows = new Map(diagnose(data).map(row=>[row.id,row]));
    const recovered = i===4;
    assert.equal(rows.get("MET.population").status,recovered?"OK":"READ_ERROR");
    assert.equal(rows.get("MET.wealth").value,0);
    assert.equal(rows.get("MET.foodMonths").value,1.5);
    assert.equal(rows.get("MET.housing").value,0);
    assert.equal(rows.get("MET.plotsInConstruction").status,recovered?"OK":"INVALID_TYPE");
    for (const [role,key] of ["maleResidents1","femaleResidents1"].entries())
      assert.equal(rows.get("MET."+key).status,!recovered && i%2===role?"INVALID_TYPE":"OK");
    assert.equal(rows.get("RES.6.available").status,recovered?"OK":"READ_ERROR");
    assert.equal(rows.get("RES.6.total").value,8);
    assert.equal(rows.get("RES.17.total").status,recovered?"OK":"INVALID_TYPE");
    assert.equal(data.regions[0].available_resources[6],recovered?8:null);
    assert.doesNotMatch(line,/private/);
  });
});
