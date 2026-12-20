import test from "node:test";
import assert from "node:assert/strict";
import { inspectMap, historyStatus } from "./compatibility/context.mjs";
import { summary } from "./compatibility/summary.mjs";
import { resourcePoints } from "./history.mjs";
import { openHistoryArchive } from "./archive.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const now=Date.now();
const region={name:"PrivateTown",id:"private",settled:false,metrics:{wealth:0,foodMonths:2,
  fuelMonths:3,approval:80,order:70},resources:{},available_resources:{}};
const site={region_id:region.id,location:"private:-1:2",kind:9,label:"PrivateLabel",
  outline:[[0,0],[1,0],[0,2]],yaw:360};
const data={schema_version:2,status:"live",updated_at:new Date(now).toISOString(),
  regions:[region],calendar:{session:"SecretSession",day:1,year:1,elapsed:0},
  map_sites:[site],roads:[[[0,1],[2,3]]],mine_collapses:[],buildings:[]};

test("bad geometry is isolated, valid pins, roads and neighbouring plots survive",()=>{
  const map=inspectMap({...data,map_sites:[null,site,{...site,location:"other:0:1"},
    {...site,yaw:361},{...site,outline:[[1,2],[1,2],[1,2]]}],
    roads:[null,...data.roads,[[0,1],[2,"3"]]],buildings:[{...site,yaw:null}]});
  assert.deepEqual(map.roads,data.roads);
  assert.equal(map.sites.length,3);
  assert.equal(map.sites[0].yaw,360);
  assert.deepEqual(map.sites[1].outline,site.outline);
  assert.equal(map.sites[1].yaw,undefined);
  assert.equal(map.sites[2].outline,undefined);
  assert.equal(map.buildings[0].yaw,undefined);
  assert.equal(inspectMap(data).rows.every(r=>r.status==="OK"),true);
});

test("unknown build, waiting, stale, unreadable and incompatible exports remain distinct",()=>{
  assert.equal(summary().state,"Waiting for game");
  assert.equal(summary({...data,status:"waiting"}).state,"Waiting for game");
  assert.equal(summary(data,[],now).state,"Untested version");
  assert.equal(summary({...data,schema_version:99}).state,"Incompatible");
  for (const shift of [-9000,9000]) assert.match(summary(data,[],now+shift).report,/STALE/);
  assert.equal(summary({...data,status:"read_error"}).state,"Incompatible");
});

test("shareable report groups errors and excludes all user-controlled text",()=>{
  const result=summary({...data,regions:[region,region],roads:["PrivatePath","PrivatePath"],
    calendar:{...data.calendar,loaded_save:"SecretToken"}},[],now);
  assert.equal(result.state,"Partial compatibility");
  assert.equal(result.issues.find(i=>i.id==="MAP.roads").count,2);
  assert.match(result.report,/REG.identity/);
  assert.doesNotMatch(JSON.stringify(result),/private|secret/i);
});

test("invalid saved maps and missing quantities are gaps, sparse maps keep real zeros",()=>{
  const saved={day:366,regions:{Town:[{date:{year:1,day:365},Produced:{},Consumed:[],EndOfLogTotals:{16:"2"}},
    {date:{year:2,day:1},EndOfLogTotals:{16:0}},{date:{year:2,day:366}}]}};
  assert.equal(historyStatus(saved),"INVALID_VALUE");
  const points=resourcePoints(saved,"Town",[16]);
  assert.equal(points.length,2);
  assert.equal(points[0].stock,undefined);
  assert.equal(points[0].consumed,undefined);
  assert.equal(points[0].produced,0);
  assert.equal(points[1].stock,0);
});

test("diagnostics inspect the raw file while the archive returns only safe geometry",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"ma-check-")),file=join(dir,"export.json");
  const archive=openHistoryArchive(join(dir,"history.db"),file,dir);
  t.after(()=>{archive.close();rmSync(dir,{recursive:true});});
  assert.equal((await archive.diagnostics()).state,"Waiting for game");
  writeFileSync(file,"{");
  assert.equal((await archive.diagnostics()).state,"Incompatible");
  writeFileSync(file,JSON.stringify({...data,roads:[null,...data.roads]}));
  assert.deepEqual((await archive.collect()).roads,data.roads);
  assert.match((await archive.diagnostics()).report,/MAP.roads/);
  writeFileSync(file,JSON.stringify(data));
  assert.equal((await archive.diagnostics()).state,"Untested version");
  writeFileSync(join(dir,"saveGame_1.sav"),"synthetic");
  await archive.collect();
  assert.match((await archive.diagnostics()).report,/SAVE.file.*MISSING/);
  writeFileSync(join(dir,"saveGame_1_descr.sav"),"synthetic");
  await archive.collect();
  assert.doesNotMatch((await archive.diagnostics()).report,/SAVE.file.*MISSING/);
});
