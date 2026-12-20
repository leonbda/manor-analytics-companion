import { productionStatus } from "./compatibility/production.mjs";

export function mineStatus(b) {
  return ["Not required","Maintained","Pending","Unmaintained"][b?.maintenance];
}

export function liveOutput(b,elapsed) {
  if (!b || ![7,52].includes(b.kind) || productionStatus(b,elapsed)!=="OK") return null;
  return {item:b.output_item,days:elapsed-b.last_produced,limit:b.output_limit};
}

export function mineAlert(b,region,elapsed,saved,limits) {
  if (!b.location || b.paused || b.seasonal || !(b.workers>0) || ![7,52].includes(b.kind)) return;
  if (!["OK","MISSING"].includes(productionStatus(b,elapsed))) return;
  const live = liveOutput(b,elapsed);
  const fallback = saved?.[b.location.split(":").slice(-2).join(":")];
  const mine = live ?? (limits && fallback?.kind===b.kind ? fallback : null);
  if (!mine || !Number.isSafeInteger(mine.days) || mine.days<30 || ![14,145,146].includes(mine.item)) return;
  const limit = live ? live.limit : limits[mine.item];
  if (limit!=null) {
    if (!Number.isSafeInteger(limit) || limit<0) return;
    const stock = region.resources;
    if (!stock || typeof stock !== "object" || Array.isArray(stock)) return;
    const amount = Object.hasOwn(stock,mine.item) ? stock[mine.item] : 0;
    if (!Number.isSafeInteger(amount) || amount>=limit) return;
  }
  return {idle_days:mine.days,item:mine.item,output_source:live ? "live" : "save"};
}

// Only transitions are persisted. A new process cannot vouch for the time it missed.
export function mineJournal(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS mine_events (
    run TEXT NOT NULL, location TEXT NOT NULL, at INTEGER NOT NULL, day INTEGER NOT NULL,
    event TEXT NOT NULL, PRIMARY KEY(run,location,at))`);
  const write = db.prepare("INSERT OR IGNORE INTO mine_events VALUES (?,?,?,?,?)");
  const read = db.prepare("SELECT day,event FROM mine_events WHERE run=? AND location IN (?,?) AND at<=? ORDER BY at DESC LIMIT 50");
  let prior, previous = new Map(), collapses = new Set();
  const staffed = new Map();
  function observe(snapshot, record) {
    const {session,day,at} = record;
    if (!Array.isArray(snapshot.buildings)) { prior = null; return; }
    const start = prior?.session !== session || at-prior.at > 15000 || day-prior.day > 1 || day < prior.day;
    if (start) staffed.clear();
    const current = new Map();
    const events = snapshot.mine_collapses ?? [];
    for (const e of events) {
      if (!e.location || !e.location.startsWith(e.region_id+":")) continue;
      const state = e.phase==="rebuilding" ? "Rebuilding" : "Collapsed";
      staffed.delete(e.location);
      current.set(e.location,state);
      if (start || previous.get(e.location)!==state || !collapses.has(e.id)) {
        write.run(session,e.location,at,day,(start ? "Observed · " : "")+state);
      }
    }
    for (const b of snapshot.buildings) {
      if (![7,52].includes(b.kind) || !b.location || !Number.isInteger(b.workers)) continue;
      const state = [b.paused ? "Paused" : b.workers ? "Staffed" : "No workers",
        b.workers+"/"+b.capacity, b.seasonal ? "Seasonal" : "", b.kind===52 ? "Deep Mine" : "Mining Pit",
        mineStatus(b)].filter(Boolean).join(" · ");
      current.set(b.location,state);
      if (b.workers>0 && b.paused===false && b.seasonal===false) {
        if (staffed.get(b.location)?.kind!==b.kind) staffed.set(b.location,{kind:b.kind,day});
      } else staffed.delete(b.location);
      if (start || previous.get(b.location)!==state) {
        const old = previous.get(b.location);
        const label = start ? "Tracking started · " : ["Rebuilding","Collapsed"].includes(old) ?
          "Restored · " : old===null ? "Reappeared · " : "";
        write.run(session,b.location,at,day,label+state);
      }
    }
    if (!start) for (const [location,state] of previous) {
      if (current.has(location)) continue;
      staffed.delete(location);
      if (state!==null) write.run(session,location,at,day,"Missing from export · reason unknown");
      current.set(location,null);
    }
    for (const region of new Set(events.filter(e=>!e.location && (start || !collapses.has(e.id))).map(e=>e.region_id))) {
      write.run(session,region,at,day,"Collapse reported in town · mine unknown");
    }
    collapses = new Set(events.map(e=>e.id));
    previous = current;
    prior = {session,day,at};
  }
  return {observe, staffedSince(record,region,key) {
    if (record.session===prior?.session && record.at-prior.at<=15000)
      return staffed.get(region+":"+key)?.day;
  }, history(record,region,key,loaded) {
    const rows = read.all(record.session,region+":"+key,region,record.at);
    if (loaded?.run && loaded.run!==record.session && rows.length<50) {
      const older = read.all(loaded.run,region+":"+key,region,loaded.updated);
      rows.push(...older.slice(0,50-rows.length).map(r=>({...r,previous:true})));
    }
    return rows;
  }};
}

export function mineEvidence(saved, name, shop) {
  if (shop.last == null) return null;
  const days = saved.clock.daysTotal-shop.last;
  const span = Math.min(days,365);
  if (span < 1) return null;
  const rows = saved.regions?.[name]?.slice(-span);
  if (!rows || rows.length!==span || !rows.every((r,i)=>r.EndOfLogTotals && r.date &&
      (r.date.year-1)*365+r.date.day===saved.day-span+1+i)) return null;
  const item = shop.output.find(([age])=>age===days)?.[1] ?? saved.mines?.[shop.key]?.item;
  const range = id => {
    const values = rows.map(r=>r.EndOfLogTotals[id] ?? 0);
    return [Math.min(...values),Math.max(...values)];
  };
  return {span,tools:range(6),planks:range(17),item,stock:item ? range(item) : null,
    produced:item && rows.every(r=>r.Produced) ? rows.reduce((n,r)=>n+(r.Produced[item] ?? 0),0) : null};
}
