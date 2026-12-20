import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { snapshots, display } from "../tests/production-cases.mjs";
import { inspectProduction, productionStatus } from "./compatibility/production.mjs";
import { diagnose } from "./compatibility/validate.mjs";
import { formatReport } from "./compatibility/report.mjs";
import { producerOutput } from "./archive.mjs";
import { mineAlert, mineJournal } from "./mines.mjs";

test("tracker and limit exceptions isolate output without discarding staff or adjacent buildings",()=>{
  assert.equal(snapshots.length,8);
  const rows = snapshots.map(s=>display(s).buildings.map(b=>b.idle_days));
  assert.deepEqual(rows.slice(0,4),[[undefined,undefined,undefined],[31,31,31],[undefined,undefined,32],[33,33,33]]);
  assert.equal(rows[6][0],undefined);
  assert.equal(rows[7][0],37);
  const failed = snapshots[2];
  assert.ok(failed.buildings.every(b=>b.workers===1 && b.location));
  const report = formatReport(diagnose(failed));
  assert.match(report,/PROD.log region\[0\] READ_ERROR/);
  assert.match(report,/MINE.work region\[0\] READ_ERROR/);
  assert.doesNotMatch(report,/Fixture|private log|private limit/);
  assert.deepEqual(snapshots[3].buildings[0].tasks,[27]);
});

test("reject malformed multi-product dates and limits before selecting the latest output",()=>{
  const b={kind:20,production_days:{5:20,33:71},output_limits:{}};
  for (const change of [{production_days:[30]},{production_days:{5:20,33:"89"}},
      {production_days:{5:20,33:101}},{production_days:{257:1}},{production_days:{261:1}},
      {production_days:{5:0}},{output_limits:{5:null}},{output_limits:{5:-1}},
      {production_error:"READ_ERROR"},{production_state:"waiting"}])
    assert.equal(producerOutput({...b,...change},100),null);
  assert.equal(producerOutput(b,100).days,30);
});

test("damaged live mine data cannot borrow the previous save's alert",()=>{
  const mine=snapshots[1].buildings[0];
  const saved={"1:-2":{kind:52,item:146,days:50}};
  const alert=b=>mineAlert(b,{resources:{}},101,saved,{});
  for (const change of [{last_produced:102},{output_item:16},{output_limit:"10"},{last_produced:null},
      {production_error:"READ_ERROR"}]) assert.equal(alert({...mine,...change}),undefined);
  for (const production_state of ["empty","waiting"]) {
    const b={...mine,production_state};
    delete b.last_produced;
    delete b.output_item;
    assert.equal(alert(b),undefined);
  }
  assert.equal(productionStatus(mine,101),"OK");
  assert.equal(alert(mine).output_source,"live");
});

test("maintenance and task failures remain independent",()=>{
  const snapshot=snapshots[1], mine=snapshot.buildings[0];
  const row=change=>inspectProduction({...snapshot,buildings:[{...mine,...change}]}).clean[0];
  assert.deepEqual(row({maintenance:4}).tasks,[65]);
  assert.equal(row({maintenance:"1"}).maintenance,undefined);
  assert.equal(row({tasks:[-1]}).maintenance,1);
  assert.equal(row({tasks:"65"}).tasks,undefined);
  assert.equal(row({tasks:undefined}).maintenance,1);
});

test("only verified transitions enter the SQLite mine journal",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    const journal=mineJournal(db);
    const record={session:"test",day:100,at:0};
    for (const snapshot of snapshots) {
      const {buildings,events}=display(snapshot);
      record.at+=2000;
      record.day++;
      journal.observe({buildings,mine_collapses:events},record);
    }
    const log=journal.history(record,"Fixture","1:-2").map(r=>r.event);
    assert.match(log[0],/^Restored/);
    assert.deepEqual(log.slice(1,3),["Rebuilding","Collapsed"]);
    const event=snapshots[4].mine_collapses[0];
    const events=entries=>inspectProduction({...snapshots[4],mine_collapses:entries}).events;
    assert.deepEqual(events([null,{...event,phase:"fire"},{...event,location:"other:1:2"},
      {...event,kind:4},event,event]),[event]);
    assert.deepEqual(events({}),[]);
  } finally { db.close(); }
});
