import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mineJournal,mineEvidence,mineAlert} from "./mines.mjs";

test("Live output overrides old warnings and works independently of a save", () => {
  const b={kind:52,location:"r:1:2",workers:4,output_item:146,output_limit:600,last_produced:70};
  const r={resources:{146:410}};
  const saved={"1:2":{kind:52,item:146,days:51}};
  assert.deepEqual(mineAlert(b,r,100),{idle_days:30,item:146,output_source:"live"});
  assert.equal(mineAlert(b,r,99,saved,{}),undefined);
  assert.equal(mineAlert({...b,last_produced:100},r,100,saved,{}),undefined);
  assert.equal(mineAlert({...b,output_limit:410},r,100,saved,{}),undefined);
  for (const change of [{seasonal:true},{paused:true},{workers:0}])
    assert.equal(mineAlert({...b,...change},r,100),undefined);
  assert.equal(mineAlert({...b,last_produced:undefined},r,100,saved,{}),undefined);
  assert.equal(mineAlert({...b,last_produced:undefined,output_item:undefined,output_limit:undefined},r,100,saved,{}).output_source,"save");
  assert.equal(mineAlert({...b,last_produced:101},r,100),undefined);
});

test("Mine transitions use location, keep town collapses separate and restart after gaps", () => {
  const db = new DatabaseSync(":memory:");
  const journal = mineJournal(db);
  const mine = {kind:52, location:"a:1:2", workers:4, capacity:4,paused:false,seasonal:false};
  const other = {...mine,location:"a:2:3"};
  const event = {id:"x",region_id:"a"};
  const record = {session:"s",day:100,at:0};
  const add = (list,events=[]) => {
    record.at+=2000;
    journal.observe({buildings:list,mine_collapses:events},record);
  };
  const log = (key="1:2") => journal.history(record,"a",key).map(e=>e.event);
  add([mine,other]);
  record.day++;
  add([other,mine]);
  assert.equal(journal.staffedSince(record,"a","1:2"),100);
  assert.equal(log().length,1);
  add([{...mine,paused:true},other]);
  assert.equal(journal.staffedSince(record,"a","1:2"),undefined);
  add([other],[event]);
  add([other],[event]);
  add([{...mine,workers:0},other]);
  assert.match(log()[0],/Reappeared.*No workers/);
  assert.equal(log().filter(t=>t.includes("Missing")).length,1);
  assert.equal(log("2:3").length,2);
  assert.match(log("2:3")[0],/mine unknown/);
  add([{...mine,workers:1,seasonal:true},other]);
  assert.match(log()[0],/1\/4.*Seasonal/);
  record.at+=20000;
  add([mine,other]);
  assert.equal(journal.staffedSince(record,"a","1:2"),101);
  assert.match(log()[0],/Tracking started/);
  record.session="different";
  add([mine]);
  assert.equal(log().length,1);
  const linked=journal.history(record,"a","1:2",{run:"s",updated:6000});
  assert.equal(linked.length,3);
  assert.equal(linked[1].previous,true);
  assert.match(linked[1].event,/Paused/);
  db.close();
});

test("A collapse, rebuild and recovery only affect the original location", () => {
  const db = new DatabaseSync(":memory:");
  const journal = mineJournal(db);
  const a = {kind:52, location:"a:1:2", workers:4, capacity:4,paused:false,seasonal:false,maintenance:1};
  const b = {...a,location:"a:3:4"};
  const rec = {session:"s",day:100,at:0};
  const tick = (rows,phase) => {
    rec.at+=2000;
    journal.observe({buildings:[b,...rows],mine_collapses:phase ?
      [{id:"1",location:a.location,region_id:"a",phase}] : []},rec);
  };
  tick([a]);
  tick([{...a,maintenance:2}]);
  tick([],"rubble");
  tick([],"rubble");
  assert.equal(journal.staffedSince(rec,"a","1:2"),undefined);
  tick([],"rebuilding");
  tick([a]);
  const log = journal.history(rec,"a","1:2").map(r=>r.event);
  assert.equal(log.length,5);
  assert.match(log[0],/^Restored/);
  assert.deepEqual(log.slice(1,3),["Rebuilding","Collapsed"]);
  assert.match(log[3],/Pending/);
  assert.equal(journal.history(rec,"a","3:4").length,1);
  db.close();
});

test("Stock ranges cover only days without output and preserve unknown values", () => {
  const shop = {key:"1:2",last:8,output:[[2,146,1]]};
  const days = [0,5,7].map((n,i)=>({date:{year:1,day:8+i},EndOfLogTotals:{6:n,146:400+n},Produced:{146:n}}));
  const saved = {day:10,clock:{daysTotal:10},regions:{Town:days}};
  assert.deepEqual(mineEvidence(saved,"Town",shop),
    {span:2,item:146,tools:[5,7],planks:[0,0],stock:[405,407],produced:12});
  assert.equal(mineEvidence(saved,"Town",{...shop,last:null}),null);
  assert.equal(mineEvidence(saved,"Town",{...shop,last:10}),null);
  delete days[2].EndOfLogTotals;
  assert.equal(mineEvidence(saved,"Town",shop),null);
});
