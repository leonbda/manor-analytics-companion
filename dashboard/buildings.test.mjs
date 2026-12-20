import test from "node:test";
import assert from "node:assert/strict";
import { cycles, snapshots } from "../tests/building-cases.mjs";
import { inspectBuildings } from "./compatibility/buildings.mjs";
import { diagnose } from "./compatibility/validate.mjs";
import { formatReport } from "./compatibility/report.mjs";
import { workshopAlerts } from "./archive.mjs";

const [initial,failed,recovered] = cycles;
const [mill,farm,shop] = recovered.clean;
const inspect = buildings => inspectBuildings({...snapshots[0],buildings});
const alerts = buildings => workshopAlerts({clock:{daysTotal:120},
  workshops:{"3:-2":{job:74,region:"Town",products:[323],last:80}}},"Town",
  {id:"Fixture",resources:{}},inspect(buildings).clean,120);

test("Lua isolates site, staff, animal, assignment and recipe failures then recovers",()=>{
  assert.equal(snapshots.length,3);
  assert.deepEqual(snapshots.map(s=>s.building_read_errors),[0,1,0]);
  assert.deepEqual(failed.rows.filter(r=>r.status==="READ_ERROR").map(r=>r.id),
    ["BLD.site","BLD.staff","BLD.animal","BLD.artisan","BLD.recipes"]);
  assert.equal(failed.clean.length,4);
  assert.equal(failed.clean[0].workers,undefined);
  assert.equal(failed.clean[1].workers,1);
  assert.equal(failed.clean[3].workers,0);
  assert.equal(initial.clean[1].plough,false);
  assert.equal(farm.animals,0);
  assert.equal(mill.location,"Fixture:1:-2");
  assert.ok(recovered.rows.every(r=>["OK","NOT_APPLICABLE"].includes(r.status)));
  const report = formatReport(diagnose(snapshots[1]));
  assert.match(report,/BLD.recipes region\[0\] READ_ERROR/);
  assert.doesNotMatch(report,/Fixture|private fixture|undefined/);
});

test("empty, failed and malformed recipe reads cannot revive saved alerts",()=>{
  assert.deepEqual(initial.clean[2].recipes,[]);
  assert.equal(failed.clean[2].recipes,undefined);
  assert.deepEqual(alerts(initial.clean),[]);
  assert.deepEqual(alerts(failed.clean),[]);
  for (const change of [{recipes:null},{recipes:"358"},{recipes:[-1]},{recipes:["358"]},
      {recipes:undefined},{recipes_error:"READ_ERROR"},{workers:-1},{workers:"2"},
      {seasonal:null},{paused:0},{artisan_error:"READ_ERROR"},{location:"other:3:-2"}])
    assert.deepEqual(alerts([{...shop,...change}]),[]);
  assert.deepEqual(alerts(recovered.clean),[]); // No calendar yet, so the tracker is waiting.
  const legacy = {...shop};
  delete legacy.production_state;
  assert.deepEqual(alerts([legacy]),[{job:74,days:40,minimum:false}]);
});

test("invalid workers and animal roles isolate only their own fields",()=>{
  for (const change of [{workers:-1},{workers:0.5},{workers:null},{capacity:0},
    {capacity:"2"},{seasonal:1},{paused:"false"}]) {
    const [row,other] = inspect([{...farm,...change},mill]).clean;
    assert.equal(row.workers,undefined);
    assert.equal(row.animals,0);
    assert.equal(other.workers,0);
  }
  for (const role of [12,15,16,99,"12"]) {
    const [row] = inspect([{...farm,animal_role:role}]).clean;
    assert.equal(row.animals,[12,15,16].includes(role)?0:undefined);
    assert.equal(row.workers,1);
  }
});

test("invalid sites and duplicate coordinates never link to another workshop",()=>{
  assert.equal(inspect(null).rows[0].status,"INVALID_TYPE");
  assert.equal(inspect(undefined).rows[0].status,"MISSING");
  assert.deepEqual(inspect([null,{...mill,region_id:"missing"},{...shop,kind:8}]).clean,[]);
  assert.deepEqual(alerts([shop,{...shop}]),[]);
  assert.ok(inspect([shop,{...shop}]).clean.every(b=>!b.location));
});
