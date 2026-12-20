const object = value => value !== null && typeof value==="object" && !Array.isArray(value);
const text = value => typeof value==="string" && value.trim().length>0;
const point = p => Array.isArray(p) && p.length===2 && p.every(Number.isSafeInteger);
const line = (points,n) => Array.isArray(points) && points.length>=n && points.every(point);
export const validDate = date => Number.isInteger(date?.year) && date.year>=1 && date.year<=10000 &&
  Number.isInteger(date.day) && date.day>=1 && date.day<=365;
export const validClock = c => validDate(c) && text(c.session) && c.session.length<=200 &&
  Number.isSafeInteger(c.elapsed) && c.elapsed>=0;
export function uniqueRegions(regions) {
  return Array.isArray(regions) && regions.length>0 && regions.every(r=>text(r?.id) && text(r.name)) &&
    ["id","name"].every(key=>new Set(regions.map(r=>r[key])).size===regions.length);
}

export function inspectMap(snapshot) {
  const rows=[], sites=[], roads=[], regions=new Set(snapshot.regions.map(r=>r?.id));
  const add=(id,status,path)=>rows.push({id,status,path});
  function shape(b,path) {
    const safe={...b};
    if (b.outline===undefined && b.yaw===undefined) return safe;
    let status="OK";
    if (!line(b.outline,3) || new Set(b.outline.map(p=>p.join())).size<3) {
      delete safe.outline;
      delete safe.yaw;
      status="INVALID_VALUE";
    } else if (b.yaw===undefined) status="NOT_TESTED";
    else if (!Number.isFinite(b.yaw) || Math.abs(b.yaw)>360) {
      delete safe.yaw;
      status="INVALID_VALUE";
    }
    add("MAP.shape",status,path);
    return safe;
  }
  const buildings=Array.isArray(snapshot.buildings) ? snapshot.buildings.map((b,i)=>
    object(b) ? shape(b,"buildings["+i+"]") : b) : undefined;
  if (Array.isArray(snapshot.map_sites)) {
    for (const [i,b] of snapshot.map_sites.entries()) {
      const path="map_sites["+i+"]";
      const pos=typeof b?.location==="string" && /^([^:]+):(-?\d+):(-?\d+)$/.exec(b.location);
      if (!pos || !regions.has(b.region_id) || pos[1]!==b.region_id ||
          !pos.slice(2).every(n=>Number.isSafeInteger(+n)) || !Number.isSafeInteger(b.kind) || b.kind<0) {
        add("MAP.label","BLOCKED",path);
        continue;
      }
      const safe=shape(b,path);
      const valid=text(b.label);
      add("MAP.label",valid?"OK":b.label===undefined?"MISSING":"INVALID_TYPE",path);
      if (!valid) { delete safe.label; delete safe.needs_choice; }
      sites.push(safe);
    }
    if (sites.length>1 && sites.every(b=>b.location.endsWith(":0:0"))) add("MAP.label","SUSPICIOUS","map_sites");
  }
  if (!Array.isArray(snapshot.roads)) add("MAP.roads",snapshot.roads===undefined?"MISSING":"INVALID_TYPE","roads");
  else {
    for (const [i,road] of snapshot.roads.entries()) {
      if (line(road,2)) roads.push(road);
      else add("MAP.roads","INVALID_VALUE","roads["+i+"]");
    }
    if (roads.length===snapshot.roads.length) add("MAP.roads","OK","roads");
  }
  return {rows,sites,roads,buildings};
}

export function contextRows(snapshot) {
  const rows=inspectMap(snapshot).rows;
  rows.push({id:"SAVE.clock",status:validClock(snapshot.calendar)?"OK":"BLOCKED"});
  if (snapshot.regions.every(object)) rows.push({id:"REG.identity",status:uniqueRegions(snapshot.regions)?"OK":"INVALID_VALUE"});
  return rows;
}

export function validAmounts(map) {
  return object(map) && Object.values(map).every(Number.isSafeInteger);
}

export function historyStatus(saved) {
  if (!object(saved?.regions)) return "MISSING";
  let found=false;
  for (const list of Object.values(saved.regions)) {
    if (!Array.isArray(list)) return "INVALID_TYPE";
    for (const row of list) {
      if (!validDate(row?.date) || (row.date.year-1)*365+row.date.day>saved.day) return "INVALID_VALUE";
      for (const field of ["EndOfLogTotals","Produced","Consumed"]) {
        if (row[field]===undefined) continue;
        if (!validAmounts(row[field])) return "INVALID_VALUE";
        found=true;
      }
    }
  }
  return found?"OK":"NOT_TESTED";
}
