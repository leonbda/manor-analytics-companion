import test from "node:test";
import assert from "node:assert/strict";
import { choiceCase } from "../tests/export.mjs";
import { diagnose, inspectUpgrades } from "./compatibility/validate.mjs";
import { formatReport } from "./compatibility/report.mjs";

const { snapshot, reads } = choiceCase();
const sites = snapshot.map_sites;
const rows = data => diagnose(data).filter(r => r.id === "MAP.choice");
const calls = i => reads[i].map(([,id,value]) => [Number(id),value]);
const source = i => inspectUpgrades(calls(i).map(([,value]) => value));

test("upgrading plots remain mapped while only completed plots raise choice alerts", () => {
  assert.equal(sites.length,25);
  assert.deepEqual(sites.at(-1), {
    region_id:"Fixture", kind:3, location:"Fixture:5000:240",
    label:"Burgage Plot · Upgrading", choice_state:"NOT_APPLICABLE"
  });
  assert.equal(reads[25],undefined);
  assert.deepEqual(sites.slice(0,5).map(s=>s.kind),[3,8,60,484,3]);
  assert.deepEqual(sites.filter(s=>"needs_choice" in s).map(s=>s.needs_choice),
    ["backyard","animal","vegetable","fruit","animal"]);
  assert.deepEqual(rows(snapshot).slice(0,5).map(r=>r.value),["backyard","animal","vegetable","fruit","animal"]);
  assert.equal(reads[1],undefined);
  assert.equal(reads[6],undefined);
  assert.equal(reads[24],undefined);
  assert.deepEqual(calls(2),[[102,"true"],[27,"false"],[28,"false"]]);
  assert.deepEqual(calls(3),[[108,"true"],[29,"false"],[30,"false"],[31,"false"]]);
  assert.deepEqual(calls(4),[[112,"true"],[32,"false"],[33,"false"],[34,"false"]]);
});

test("source distinguishes missing base, selected upgrades and failed reads", () => {
  assert.equal(source(7).status,"NOT_APPLICABLE");
  for (let i=8;i<=15;i++) {
    assert.deepEqual(calls(i).at(-1),[i+19,"true"]);
    assert.deepEqual(source(i),{status:"OK",value:"selected"});
  }
  for (const [j,status] of ["MISSING","INVALID_TYPE","INVALID_TYPE","READ_ERROR"].entries()) {
    for (const i of [16+j*2,17+j*2]) assert.equal(source(i).status,status);
  }
  const results = rows(snapshot);
  for (let i=7;i<=23;i++) {
    assert.equal(results[i-1].status,source(i).status);
    assert.equal(results[i-1].value,source(i).value);
  }
  assert.equal(results[23].status,"NOT_TESTED");
  const legacy = structuredClone(snapshot);
  delete legacy.map_sites[7].choice_state;
  assert.equal(rows(legacy)[7].status,"NOT_TESTED");
});

for (const [name,change,status] of [
  ["missing backyard", {needs_choice:undefined},"MISSING"],
  ["zero",{needs_choice:0},"INVALID_TYPE"],
  ["null",{needs_choice:null},"INVALID_TYPE"],
  ["wrong category",{needs_choice:"animal"},"INVALID_VALUE"],
  ["unknown",{needs_choice:"private"},"INVALID_VALUE"],
  ["non-plot",{kind:4},"INVALID_VALUE"],
  ["irrelevant",{kind:4,needs_choice:undefined},"NOT_APPLICABLE"],
  ["wrong town",{region_id:"other"},"BLOCKED"],
  ["missing coordinates",{location:undefined},"BLOCKED"]
]) test("MAP.choice "+name, () => {
  const data = structuredClone(snapshot);
  Object.assign(data.map_sites[0],change);
  const results = rows(data);
  assert.equal(results[0].status,status);
  assert.equal(results[1].value,"animal");
  assert.doesNotMatch(formatReport(results),/Fixture|private/);
});

test("missing and damaged site collections", () => {
  for (const [map_sites,status] of [[undefined,"MISSING"],[{}, "INVALID_TYPE"],[[null],"INVALID_TYPE"]])
    assert.equal(rows({...snapshot,map_sites})[0].status,status);
});

test("conflicting source state blocks a choice until a clean export", () => {
  const bad = structuredClone(snapshot);
  bad.map_sites[1].choice_state = "READ_ERROR";
  assert.equal(rows(bad)[1].status,"INVALID_VALUE");
  assert.equal(rows(snapshot)[1].value,"animal");
});
