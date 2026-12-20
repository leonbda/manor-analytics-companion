import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, rmSync, utimesSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openHistoryArchive} from "./archive.mjs";
import {loadToken, observedWrite} from "./lineage.mjs";
import {readClock} from "./history.mjs";

test("the starting day may omit zero daysTotal, later dates may not",()=>{
  const int = n => { const b=Buffer.alloc(4); b.writeInt32LE(n); return b; };
  const name = s => Buffer.concat([int(s.length+1),Buffer.from(s+"\0")]);
  const tag = (s,n) => Buffer.concat([name(s),name("IntProperty"),int(0),int(4),Buffer.from([0]),int(n)]);
  const date = (d,y,...rest) => Buffer.concat([tag("day",d),tag("Year",y),...rest,tag("rainMeter",5)]);
  assert.deepEqual(readClock(date(61,1),0),{day:61,Year:1,daysTotal:0});
  assert.deepEqual(readClock(date(62,1,tag("daysTotal",1)),0),{day:62,Year:1,daysTotal:1});
  assert.throws(()=>readClock(date(62,1),0),/clock/);
  assert.throws(()=>readClock(date(61,2),0),/clock/);
});

// Use the full file watcher, hash index, SQLite and history reader. Only the
// game's binary compression and serialization are replaced by JSON.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),"manor-branches-"));
  const json = join(dir,"live.json");
  const open = () => openHistoryArchive(join(dir,"history.sqlite"),json,dir,(_,__,bytes)=>JSON.parse(bytes));
  let archive = open();
  t.after(()=>{ archive.close(); rmSync(dir,{recursive:true}); });
  let at = Date.now()-13000;
  let snapshot;
  return {
    restart() { archive.close(); archive = open(); },
    diagnostics: () => archive.diagnostics(),
    publish(session,day,token,population,wealth=10) {
      at += 500;
      snapshot = {schema_version:2,status:"live", updated_at:new Date(at).toISOString(),
        calendar:session ? {session,day,year:1,elapsed:day,loaded_save:token} : undefined,
        regions:[{name:"Town",id:"a",settled:true,resources:{},metrics:{wealth,population}}],
        buildings:[{region_id:"a",kind:4,location:"a:1:2"}]};
      writeFileSync(json,JSON.stringify(snapshot));
    },
    async poll(...args) {
      this.publish(...args);
      snapshot = await archive.collect();
      archive.settlementOrder(snapshot);
      return snapshot.campaign;
    },
    save(day,stock,slot="autosave",world="map") {
      const bytes = Buffer.from(JSON.stringify({name:"save"+stock,world,day,writtenAt:at+50,clock:{daysTotal:day},
        names:["Town"],wealth:{Town:10},sites:["4:1:2"],workshops:{},settlementDays:{Town:1},
        regions:{Town:[{date:{year:1,day},EndOfLogTotals:{17:stock}}]}}));
      for (const suffix of [".sav","_descr.sav"]) {
        const path = join(dir,slot+suffix);
        writeFileSync(path,bytes);
        utimesSync(path,(at+100)/1000,(at+100)/1000);
      }
      return loadToken(bytes);
    },
    async values(metric) {
      const result = await archive.history("Town",[17],snapshot,metric);
      return result.points.map(p=>[p.day,p[metric ?? "stock"]]);
    }
  };
}

test("A → B → A, rollback, same-day changes, two continuations past the fork and restart",async t=>{
  const f = fixture(t);
  const a = await f.poll("original",9,null,90);
  await f.poll("original",10,null,100);
  const fork = f.save(10,101);
  await f.poll("original",10,null,999);
  await f.poll("original",15,null,150);
  const future = f.save(15,102);
  await f.poll("original",15,null,151);
  assert.deepEqual(await f.values(),[[10,101],[15,102]]);
  const b = await f.poll("different",10,null,5);
  assert.notEqual(a,b);
  assert.deepEqual(await f.values(),[]);
  assert.deepEqual(await f.values("population"),[[10,5]]);
  assert.equal(await f.poll("fork",10,fork),a);
  assert.deepEqual(await f.values(),[[10,101]]);
  assert.deepEqual(await f.values("population"),[[9,90]]);
  await f.poll("fork",16,fork,160);
  const alternate = f.save(16,103);
  await f.poll("fork",16,fork,161);
  f.restart();
  assert.equal(await f.poll("fork",17,fork,170),a);
  assert.deepEqual(await f.values(),[[10,101],[16,103]]);
  assert.deepEqual(await f.values("population"),[[9,90],[16,161],[17,170]]);
  assert.equal(await f.poll("back",15,future,150),a);
  assert.deepEqual(await f.values(),[[10,101],[15,102]]);
  assert.equal(await f.poll("again",16,alternate,160),a);
  assert.deepEqual(await f.values(),[[10,101],[16,103]]);
});

test("missing clock, balance or token cannot select a newer save by name",async t=>{
  const f = fixture(t);
  const first = f.save(10,100,"saveGame_0");
  f.save(20,200);
  await f.poll(null,10);
  assert.deepEqual(await f.values("wealth"),[]);
  await f.poll("empty",10,null,5,null);
  assert.deepEqual(await f.values(),[]);
  await f.poll("new",1,null,0,0);
  assert.deepEqual(await f.values("wealth"),[[1,0]]);
  await f.poll("late",13,first);
  assert.deepEqual(await f.values(),[[10,100]]);
  await f.poll("wrong",9,first);
  assert.deepEqual(await f.values(),[]);
});

test("two same-day saves with identical town balances resolve by content after slot reuse",async t=>{
  const f = fixture(t);
  await f.poll("a",10);
  const one = f.save(10,1);
  await f.poll("a",10);
  const two = f.save(10,2);
  await f.poll("a",10);
  await f.poll("b",10,one);
  assert.deepEqual(await f.values(),[[10,1]]);
  await f.poll("c",10,two);
  assert.deepEqual(await f.values(),[[10,2]]);
});

test("no association across a gap, map change, copied file, unrelated sites, or partial balance match",()=>{
  const a = {session:"A",at:100,day:1,elapsed:1,sites:["1:2:3"],towns:[{name:"X",wealth:5},{name:"Y",wealth:4}]};
  const b = {...a,at:400};
  const file = {updated:250,modified:300};
  const saved = {world:"map",day:1,clock:{daysTotal:1},writtenAt:200,wealth:{X:5,Y:4},sites:a.sites};
  assert.ok(observedWrite(saved,file,a,b));
  assert.ok(!observedWrite(saved,file,a,{...b,session:"B"}));
  assert.ok(!observedWrite(saved,file,a,{...b,at:16000}));
  assert.ok(!observedWrite(saved,file,a,b,{world:"other"}));
  for (const patch of [{writtenAt:50},{sites:[]},{wealth:{X:5,Y:7}}])
    assert.ok(!observedWrite({...saved,...patch},file,a,b));
});

test("diagnostics arriving before the first poll resolve the same export exactly once",async t=>{
  const f=fixture(t);
  const token=f.save(10,25);
  f.publish("first",11,token,8);
  const checks=await Promise.all([f.diagnostics(),f.diagnostics()]);
  for (const result of checks)
    assert.deepEqual(result.issues.filter(r=>["SAVE.identity","HIST.samples","SAVE.history"].includes(r.id)),[]);
  assert.deepEqual(await f.values(),[[10,25]]);
  assert.deepEqual(await f.values("population"),[[11,8]]);
  f.publish("first",12,"unrelated",100);
  assert.match((await f.diagnostics()).report,/SAVE.identity.*BLOCKED/);
  assert.deepEqual(await f.values("population"),[]);
});

test("changed source in a reused session blocks history even after restart",async t=>{
  const f=fixture(t);
  const token=f.save(10,25);
  await f.poll("branch",11,token,8);
  assert.deepEqual(await f.values(),[[10,25]]);
  const first=await f.diagnostics();
  assert.ok(!first.issues.some(r=>["SAVE.identity","HIST.samples","SAVE.history"].includes(r.id)));
  f.restart();
  assert.equal(await f.poll("branch",12,"unrelated",100),undefined);
  assert.deepEqual(await f.values("population"),[]);
  assert.match((await f.diagnostics()).report,/SAVE.identity.*BLOCKED/);
  await f.poll("branch",13,token,9);
  assert.deepEqual(await f.values("population"),[[11,8],[13,9]]);
  await f.poll("fresh",1,null,7);
  assert.equal(await f.poll("fresh",2,token,22),undefined);
});
