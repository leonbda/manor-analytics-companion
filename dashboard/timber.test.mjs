import { facilityAlert } from "./archive.mjs";
import { mineAlert } from "./mines.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { diagnose, validateCount } from "./compatibility/validate.mjs";
import { formatReport } from "./compatibility/report.mjs";
import { exportCases } from "../tests/export.mjs";

const timber = data => diagnose(data).filter(row => row.id.startsWith("RES.16."));
const traces = new Map();
const samples = exportCases((mode,fault,trace) => traces.set(mode+"."+fault, trace));
const valid = samples.get("total.valid");

test("Lua exports sparse timber maps and keeps construction inputs separate", () => {
  assert.equal(samples.size, 16);
  assert.deepEqual(valid.regions[0].resources, {16:12,17:3});
  assert.deepEqual(valid.regions[0].available_resources, {17:3});
  assert.deepEqual(timber(valid).map(r => [r.id,r.status,r.value]), [
    ["RES.16.total","OK",12], ["RES.16.available","OK",0]
  ]);
});

for (const [mode,map] of [["total","resources"],["available","available_resources"]]) {
  const id = "RES.16." + mode;
  test(id + " distinguish raw Lua outcomes before serialization", () => {
    for (const [fault,trace] of Object.entries({
      valid:"number",zero:"number",missing:"nil",text:"string",
      numericString:"string",fraction:"fraction",exception:"exception"
    })) assert.equal(traces.get(mode+"."+fault),trace);
  });
  test(id + " isolates failed source reads and recovers", () => {
    for (const [fault,status] of Object.entries({
      missing:"MISSING",text:"INVALID_TYPE",numericString:"INVALID_TYPE",fraction:"INVALID_VALUE",exception:"READ_ERROR"
    })) {
      const snapshot = samples.get(mode + "." + fault);
      assert.equal(snapshot.status,"live");
      assert.equal(snapshot.regions[0][map][16],null);
      assert.equal(snapshot.regions[0][map][17],3);
      assert.equal(timber(snapshot).find(r=>r.id===id).status,status);
      assert.equal(timber(snapshot).find(r=>r.id!==id).status,"OK");
    }
    assert.equal(diagnose(samples.get(mode+".recovered")).find(r=>r.id===id).status,"OK");
    assert.equal(validateCount("8").status, "INVALID_TYPE");
    assert.equal(validateCount(undefined).status, "MISSING");
    assert.equal(Object.hasOwn(samples.get(mode + ".zero").regions[0][map],16), false);
  });

  for (const [name,mutate,status,value] of [
    ["valid", r => r[map][16]=9, "OK", 9],
    ["explicit zero", r => r[map][16]=0, "OK", 0],
    ["empty map", r => r[map]={}, "OK", 0],
    ["absent key", r => delete r[map][16], "OK", 0],
    ["missing map", r => delete r[map], "MISSING"],
    ["null map", r => r[map]=null, "INVALID_TYPE"],
    ["array", r => r[map]=[], "INVALID_TYPE"],
    ["string", r => r[map][16]="private data", "INVALID_TYPE"],
    ["numeric string", r => r[map][16]="12", "INVALID_TYPE"],
    ["false", r => r[map][16]=false, "INVALID_TYPE"],
    ["null", r => r[map][16]=null, "INVALID_TYPE"],
    ["fraction", r => r[map][16]=1.25, "INVALID_VALUE"],
    ["unsafe", r => r[map][16]=2**53, "INVALID_VALUE"]
  ]) test(id + " " + name, () => {
    const snapshot = structuredClone(valid);
    snapshot.regions.push(structuredClone(snapshot.regions[0]));
    mutate(snapshot.regions[1]);
    const rows = timber(snapshot);
    const result = rows.find(row => row.region===1 && row.id===id);
    assert.equal(result.status,status);
    assert.equal(result.value,value);
    assert.equal(rows.filter(row => row!==result && row.status==="OK").length,3);
    const report = formatReport(rows);
    assert.ok(report.includes(id + " region[1] " + status));
    assert.doesNotMatch(report,/Fixture|private data/);
  });
}

test("no inferred timber counts without a valid live envelope", () => {
  for (const [change,status] of [
    [{schema_version:3},"BLOCKED"], [{status:"waiting"},"NOT_TESTED"],
    [{regions:[]},"INVALID_VALUE"], [{regions:[null]},"INVALID_TYPE"]
  ]) {
    const rows = diagnose({...valid,...change}).filter(r=>r.id.startsWith("SYS.") || r.id==="REG.identity");
    assert.deepEqual(rows.map(row=>row.status),[status]);
    assert.ok(!("value" in rows[0]));
  }
});

test("output limits wait for trustworthy totals and recover on sparse zero", () => {
  const camp = {kind:4,paused:false,seasonal:false,workers:1,output_limits:{16:10}};
  const idle = region => facilityAlert(camp,region,{days:40,item:16});
  assert.equal(idle(samples.get("total.exception").regions[0]),undefined);
  assert.equal(idle({resources:{16:10}}),undefined);
  assert.equal(idle({resources:{}}).idle_days,40);
  const mine = {...camp,kind:7,location:"A:2:3",output_item:14,last_produced:1,output_limit:10};
  assert.equal(mineAlert(mine,{},41),undefined);
  assert.equal(mineAlert(mine,{resources:{}},41).idle_days,40);
});
