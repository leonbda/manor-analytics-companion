import test from "node:test";
import assert from "node:assert/strict";
import { trackWorkshops, workshopAlerts, workshopDetails, facilityDetails, producerOutput, facilityAlert } from "./archive.mjs";

const towns = new Map([["a","Town"],["b","Other"]]);
const saw = {kind:18, region:"Town", key:"1:2", built:30, recipes:[{output:17,inputs:[16]}]};
const idle = {...saw,key:"3:4",built:20,region:null,state:"Paused"};
const savedBuildings = {facilities:[saw,idle],clock:{daysTotal:500},day:550,
  productionLimits:{Town:{17:200}}, inputReserves:{Town:{17:{16:15}}}};
const building = region_id => ({kind:18,region_id});

test("Sawpits retain their own dates, regional reserves and an unambiguous paused building", () => {
  const result = facilityDetails(savedBuildings,"Town",18,[building("a"),building("a")],towns);
  assert.deepEqual(result.shops.map(b=>b.built),[20,30]);
  assert.equal(result.shops[0].inferred,true);
  assert.equal(result.shops[1].recipes[0].reserve[16],15);
  assert.equal(result.limits[17],200);
  assert.equal(idle.region,null);
  assert.equal(facilityDetails(savedBuildings,"Town",32,[{kind:32,region_id:"a"}],towns),null);
});

test("Never allocate unstaffed buildings by list order or resolve conflicting mine locations", () => {
  const data = {...savedBuildings, facilities:[idle,{...idle,key:"5:6"}]};
  assert.equal(facilityDetails(data,"Town",18,[building("a"),building("b")],towns),null);
  const mine = {...saw,kind:52};
  const live = [{kind:52,region_id:"b",location:"b:1:2"}];
  assert.equal(facilityDetails({...data,facilities:[mine]},"Other",52,live,towns),null);
  const noWorkers = {...mine,region:null};
  assert.equal(facilityDetails({...data,facilities:[noWorkers]},"Other",52,live,towns).shops[0].inferred,false);
});

test("Workshop detail uses the matching town and job in plot age order, including paused shops", () => {
  const saved = {workshopVersion:2, day:515, clock:{daysTotal:455}, workshops:{
    younger:{region:"Town",job:22,built:230,inactive:true}, older:{region:"Town",job:22,built:150},
    elsewhere:{region:"Other",job:22,built:100}, another:{region:"Town",job:74,built:1}
  }};
  assert.deepEqual(workshopDetails(saved,"Town",22,2).shops.map(s=>s.built), [150,230]);
  assert.equal(workshopDetails(saved,"Town",22,3), null);
  assert.equal(workshopDetails({...saved, workshopVersion:1},"Town",22,2), null);
});

const shop = {region:"Town", job:74, products:[323], built:1, last:null, since:100};
const save = (day, workshops) => ({world:"A", clock:{daysTotal:day}, workshops});
const alerts = (saved, stock = 0, count = Object.keys(saved.workshops).length) =>
  workshopAlerts(saved, "Town", {id:"a", resources:{323:stock}},
    Array.from({length:count}, () => ({region_id:"a", job:74})));

test("Only eligible shops at 20 days and above, independently of neighbours", () => {
  const saved = save(120, {
    a:{...shop, last:100}, b:{...shop, last:101}, c:{...shop, inactive:true},
    d:{...shop, last:5}, e:{...shop}
  });
  assert.deepEqual(alerts(saved), [
    {job:74, days:20, minimum:false}, {job:74, days:115, minimum:false}, {job:74, days:20, minimum:true}
  ]);
  assert.deepEqual(alerts(saved, 0, 4), []);
  saved.productionLimits = {Town:{323:5}};
  assert.deepEqual(alerts(saved, 5), []);
  assert.equal(alerts(saved, 4).length, 3);
  saved.workshops.a.last = 120;
  assert.equal(alerts(saved).length, 2);
});

test("First observation survives linked saves but not a different workshop or world", () => {
  const first = save(100, {a:shop});
  const next = save(119, {a:{...shop, since:119}});
  trackWorkshops(next, first);
  assert.deepEqual(alerts(next), []);
  const last = save(120, {a:{...shop, since:120}});
  trackWorkshops(last, next);
  assert.deepEqual(alerts(last), [{job:74, days:20, minimum:true}]);
  for (const previous of [undefined, {...first, world:"B"}, save(100, {}),
    ...[{built:2}, {job:11}, {region:"Elsewhere"}, {last:90}].map(change =>
      save(100, {a:{...shop, ...change}}))]) {
    const current = save(120, {a:{...shop, since:120}});
    trackWorkshops(current, previous);
    assert.deepEqual(alerts(current), []);
  }
});
test("Live shops need no save, filter old plot goods and clear immediately on production", () => {
  const town = {id:"a",resources:{323:10}};
  const row = {location:"a:1:2",region_id:"a",job:74,workers:2,paused:false,seasonal:false,
    recipes:[358],production_days:{323:100,3:120},output_limits:{}};
  const get = (changes={},day=120,saved=null) => workshopAlerts(saved,"Town",town,[{...row,...changes}],day);
  assert.deepEqual(get(),[{job:74,days:20,minimum:false,source:"live"}]);
  assert.deepEqual(get({},119),[]);
  for (const change of [{workers:0},{paused:true},{seasonal:true},{recipes:[]},{output_limits:{323:10}}])
    assert.deepEqual(get(change),[]);
  const saved = save(120,{"1:2":{...shop,last:80}});
  assert.deepEqual(get({production_days:{323:120}},120,saved),[]);
  assert.deepEqual(get({production_days:undefined},120,saved),[]); // Limits alone are a partial live record.
  assert.deepEqual(get({production_days:undefined,output_limits:undefined},120,saved),[{job:74,days:40,minimum:false}]);
  assert.deepEqual(get({location:"a:1:3",production_days:undefined,output_limits:undefined},120,saved),[]);
});

test("Multiple products, mill day alignment, staffing and facility limits", () => {
  const row = {kind:20,workers:1,paused:false,seasonal:false,production_days:{5:20,33:71},output_limits:{5:20,33:10}};
  const output = producerOutput(row,100);
  assert.deepEqual(output,{item:33,days:30,limit:10});
  const town = {resources:{5:20,33:9}};
  assert.equal(facilityAlert(row,town,output).idle_days,30);
  assert.equal(facilityAlert(row,town,producerOutput(row,99)),undefined);
  assert.equal(facilityAlert({...row,seasonal:true},town,output),undefined);
  town.resources[33]++;
  assert.equal(facilityAlert(row,town,output),undefined);
});

