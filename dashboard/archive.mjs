import { inspectMap, uniqueRegions, validClock, historyStatus } from "./compatibility/context.mjs";
import { summary } from "./compatibility/summary.mjs";
import { inspectProduction, productionStatus } from "./compatibility/production.mjs";
import { inspectBuildings, eligibleWorkshop } from "./compatibility/buildings.mjs";
import { lineageStore, loadToken, observedWrite, siteKeys } from "./lineage.mjs";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync, gunzipSync } from "node:zlib";
import { mineJournal, mineEvidence, mineStatus, liveOutput, mineAlert } from "./mines.mjs";
import { discoverSaves, gameDate, gameDay, readSave, resourcePoints, workshopProducts, recipeOutput, processes } from "./history.mjs";

const encode = value => gzipSync(JSON.stringify(value));
const decode = value => JSON.parse(gunzipSync(value));
const hasTowns = (checkpoint, names) => names.every(name => checkpoint.names.includes(name));

export function trackWorkshops(saved, prior) {
  if (!prior?.workshops || prior.world !== saved.world || prior.clock.daysTotal > saved.clock.daysTotal) return;
  for (const [location, shop] of Object.entries(saved.workshops)) {
    const prev = prior.workshops[location];
    if (!shop.inactive && !prev?.inactive && prev?.job === shop.job && prev.region === shop.region && prev.built === shop.built &&
        prev.last === null && shop.last === null) shop.since = prev.since;
  }
}

export function workshopDetails(saved, name, job, count) {
  if (saved?.workshopVersion !== 2 || !count) return null;
  const shops = Object.entries(saved.workshops).filter(([,s]) => s.job === job && s.region === name)
    .map(([key,s]) => ({...s,key}))
    .sort((a,b) => a.built - b.built);
  if (shops.length !== count) return null;
  return {shops, day:saved.day, elapsed:saved.clock.daysTotal, limits:saved.productionLimits?.[name] ?? {}};
}

export function facilityDetails(saved, name, kind, buildings, towns) {
  const live = buildings.filter(b => b.kind === kind);
  const places = saved.facilities?.filter(b => b.kind === kind) ?? [];
  if (!places.length) return null;
  const remaining = new Map();
  const located = new Map();
  for (const b of live) {
    const town = towns.get(b.region_id);
    if (!town) return null;
    remaining.set(town,(remaining.get(town) ?? 0)+1);
    if (b.location) located.set(b.location.split(":").slice(-2).join(":"),town);
  }
  const shops = [], unresolved = [];
  for (const place of places) {
    const location = located.get(place.key);
    if (located.size && (!location || (place.region && location !== place.region))) return null;
    const town = location ?? place.region;
    if (!town) { unresolved.push(place); continue; }
    remaining.set(town,(remaining.get(town) ?? 0)-1);
    if (town === name) shops.push(place);
  }
  // Only infer a missing assignment if one town accounts for every unmatched building.
  if (remaining.get(name) > 0) {
    if (remaining.get(name) !== unresolved.length || [...remaining].some(([t,n]) => t !== name && n !== 0)) return null;
    shops.push(...unresolved);
  }
  if (!shops.length || shops.length !== live.filter(b => towns.get(b.region_id) === name).length) return null;
  const reserves = saved.inputReserves?.[name];
  return {day:saved.day, elapsed:saved.clock.daysTotal, limits:saved.productionLimits?.[name] ?? {},
    shops:shops.sort((a,b) => a.built-b.built || a.key.localeCompare(b.key)).map(place => ({
      ...place, region:name, inferred:!place.region && !located.has(place.key),
      recipes:place.recipes.map(r => ({...r,reserve:reserves ? reserves[r.output] ?? {} : null}))
    }))};
}

// A plot can retain production from its previous use. Only the current trade counts.
export function producerOutput(b, elapsed) {
  const valid = b.job ? workshopProducts[b.job] : processes[b.kind];
  if (!valid || !b.production_days || productionStatus(b,elapsed)!=="OK") return null;
  let latest = null;
  for (const [id,day] of Object.entries(b.production_days)) {
    const item = Number(id);
    if (valid.length && !valid.includes(item)) continue;
    const last = day - (b.kind === 20 ? 1 : 0);
    if (!Number.isSafeInteger(day) || last < 0 || last > elapsed) continue;
    const days = elapsed - last;
    if (!latest || days < latest.days) latest = {item, days, limit:b.output_limits?.[id]};
  }
  return latest;
}

function suppressOutputAlert(region, products, limits) {
  // A product with confirmed headroom is enough to evaluate the alert.
  return products.length > 0 && products.every(id => {
    if (limits?.[id] == null) return false;
    const stock = region.resources;
    if (!stock || typeof stock !== "object" || Array.isArray(stock)) return true;
    if (Number(id) === 16 && region.timber_errors?.total !== undefined) return true;
    const amount = Object.hasOwn(stock,id) ? stock[id] : 0;
    return !Number.isSafeInteger(amount) || amount >= limits[id];
  });
}

export function facilityAlert(b, region, output) {
  if (!output || output.days < 30 || b.paused !== false || b.seasonal !== false || !(b.workers > 0)) return;
  const products = processes[b.kind];
  if (!products || suppressOutputAlert(region, products.length ? products : Object.keys(b.production_days), b.output_limits)) return;
  return {idle_days:output.days, item:output.item, output_source:"live"};
}

export function workshopAlerts(saved, name, region, buildings, elapsed) {
  const alerts = [];
  const shops = Object.entries(saved?.workshops ?? {}).filter(([,s]) => s.region === name);
  const local = buildings.filter(b => b.region_id === region.id && workshopProducts[b.job]);
  const limits = saved?.productionLimits?.[name];
  function fallback(shop) {
    if (!shop || shop.inactive || suppressOutputAlert(region,shop.products,limits)) return;
    const days = saved.clock.daysTotal - (shop.last ?? shop.since);
    if (days >= 20) alerts.push({job:shop.job,days,minimum:shop.last === null});
  }
  for (const job of new Set(local.map(b => b.job))) {
    const rows = local.filter(b => b.job === job);
    const group = shops.filter(([,s]) => s.job === job);
    // Legacy exports have no coordinates. Never assign individual plots by list order.
    if (rows.every(b => !b.location && productionStatus(b,elapsed)==="MISSING" && !b.site_error && !b.artisan_error && !b.recipes_error &&
      b.workers === undefined && b.recipes === undefined && b.paused === undefined && b.seasonal === undefined) && rows.length === group.length) {
      for (const [,shop] of group) fallback(shop);
      continue;
    }
    for (const b of rows) {
      if (!b.location || !eligibleWorkshop(b)) continue;
      if (!["OK","MISSING"].includes(productionStatus(b,elapsed))) continue;
      const shop = group.find(([key]) => b.location === region.id+":"+key)?.[1];
      const output = producerOutput(b,elapsed);
      if (!output) {
        if (!b.production_days || shop?.last === null) fallback(shop);
        continue;
      }
      if (output.days < 20) continue;
      const active = b.recipes.map(id => recipeOutput[id] ?? id).filter(id => workshopProducts[job].includes(id));
      const products = active?.length ? active : shop?.products ?? workshopProducts[job];
      if (!suppressOutputAlert(region,products,b.output_limits ?? limits))
        alerts.push({job,days:output.days,minimum:false,source:"live"});
    }
  }
  return alerts;
}

const sampledMetrics = [
  "foodMonths", "fuelMonths", "approval", "order", "unassigned", "assigned", "homeless",
  "housing", "plotsConstructed", "plotsInConstruction", "plotsOccupied", "population", "monthlyMigration",
  ...[1, 2, 3, 4].flatMap(level => [
    `familiesLevel${level}`, `plotsOccupied${level}`, `maleResidents${level}`, `femaleResidents${level}`
  ]),
  "livestock", "oxen", "horses", "mules", "sheep", "lambs", "cattle", "calves", "goats", "pigs",
  "chickens", "hounds", "stableCapacity", "pastureCapacity", "oxenUnassigned", "horsesUnassigned", "mulesUnassigned"
];
const animalGroups = {
  stableSpace: ["oxen", "horses", "mules"],
  pastureSpace: ["sheep", "lambs", "cattle", "calves"],
  backyardAnimals: ["goats", "pigs", "chickens"]
};
export const dailyMetrics = new Set(["wealth", ...sampledMetrics, ...Object.keys(animalGroups)]);

function sampledValue(town, metric) {
  if (!Object.hasOwn(animalGroups, metric)) return town[metric];
  const counts = animalGroups[metric].map(id => town[id]);
  if (counts.every(Number.isFinite)) return counts.reduce((sum, count) => sum + count, 0);
}

function liveRecord(snapshot, fresh = true) {
  const { calendar, updated_at: updated } = snapshot;
  if (snapshot.status !== "live" || !uniqueRegions(snapshot.regions) || !validClock(calendar) ||
      !Number.isFinite(Date.parse(updated)) || (fresh && Math.abs(Date.now() - Date.parse(updated)) > 15000)) return;
  const towns = snapshot.regions.filter(region => region.settled === true)
    .map(({ id, name, metrics, metric_errors }) => {
      const town = { id, name };
      for (const key of ["wealth", ...sampledMetrics])
        if (Number.isFinite(metrics?.[key]) && !Object.hasOwn(metric_errors ?? {},key)) town[key] = metrics[key];
      return town;
    });
  return {
    token: calendar.loaded_save, sites: siteKeys(snapshot),
    session: calendar.session, day: gameDay(calendar), elapsed: calendar.elapsed, at: Date.parse(updated), towns
  };
}

export function openHistoryArchive(path, snapshotPath, saveDirectory, parseSave = readSave) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS checkpoints (
      id TEXT PRIMARY KEY, parent TEXT, run TEXT, day INTEGER NOT NULL, updated REAL NOT NULL, data BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, checkpoint TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS samples (
      run TEXT NOT NULL, day INTEGER NOT NULL, at INTEGER NOT NULL, towns TEXT NOT NULL, PRIMARY KEY (run, day)
    );
    CREATE TABLE IF NOT EXISTS settlement_order (
      run TEXT NOT NULL, region TEXT NOT NULL, seen_at INTEGER NOT NULL, settled_day INTEGER,
      PRIMARY KEY (run, region)
    );
  `);
  const journal = mineJournal(db);
  const branches = lineageStore(db);
  const getCheckpoint = db.prepare("SELECT data FROM checkpoints WHERE id = ?");
  const getFile = db.prepare("SELECT fingerprint, checkpoint FROM files WHERE path = ?");
  const setFile = db.prepare("INSERT OR REPLACE INTO files VALUES (?, ?, ?)");
  const addCheckpoint = db.prepare("INSERT OR IGNORE INTO checkpoints VALUES (?, ?, ?, ?, ?, ?)");
  const updateCheckpoint = db.prepare("UPDATE checkpoints SET data = ? WHERE id = ?");
  const setSample = db.prepare(`INSERT INTO samples VALUES (?, ?, ?, ?)
    ON CONFLICT(run, day) DO UPDATE SET at=excluded.at, towns=excluded.towns
    WHERE excluded.at >= samples.at AND excluded.towns <> samples.towns`);
  const currentSample = db.prepare("SELECT 1 FROM samples WHERE run=? AND day=?");
  const getSamples = db.prepare("SELECT day, towns FROM samples WHERE run = ? AND day <= ? ORDER BY day");
  const getFirstSample = db.prepare("SELECT day, towns FROM samples WHERE run = ? ORDER BY day LIMIT 1");
  const addSettlement = db.prepare("INSERT OR IGNORE INTO settlement_order VALUES (?, ?, ?, NULL)");
  const getSettlements = db.prepare("SELECT region, seen_at, settled_day FROM settlement_order WHERE run = ?");
  const confirmSettlement = db.prepare("UPDATE settlement_order SET settled_day = ? WHERE run = ? AND region = ?");
  const cache = new Map();
  let lastSnapshot;
  const observations = [];
  let queue = Promise.resolve();
  const failed = new Set();
  let fileStatus = "NOT_TESTED";

  function checkpoint(id) {
    if (cache.has(id)) return cache.get(id);
    const source = getCheckpoint.get(id);
    if (!source) return;
    const saved = decode(source.data);
    cache.set(id, saved);
    if (cache.size > 16) cache.delete(cache.keys().next().value);
    return saved;
  }

  function observe(snapshot, record) {
    if (lastSnapshot?.at === record.at && lastSnapshot?.session === record.session) return;
    const run = branches.begin(record,checkpoint);
    if (!run) return;
    lastSnapshot = record;
    observations.push(record);
    while (observations.length && record.at - observations[0].at > 30000) observations.shift();
    setSample.run(run.id, record.day, record.at, JSON.stringify(record.towns));
    journal.observe(snapshot,record);
    for (const region of snapshot.regions) {
      if (region.settled && typeof region.id === "string") addSettlement.run(run.id, region.id, record.at);
    }
  }

  async function snapshot(raw) {
    try {
      const data = raw ? {...raw} : JSON.parse(await readFile(snapshotPath, "utf8"));
      if (data.schema_version === 2 && Array.isArray(data.regions)) {
        const map = inspectMap(data);
        data.map_sites = map.sites;
        data.roads = map.roads;
        data.buildings = inspectBuildings({...data,buildings:map.buildings}).clean;
        const {clean,events} = inspectProduction(data);
        if (data.buildings) data.buildings = clean;
        data.mine_collapses = events;
      }
      return data;
    }
    catch { return undefined; }
  }

  async function ingest(directories, record) {
    fileStatus = "NOT_TESTED";
    const sets = await Promise.all(directories.map(directory => discoverSaves(directory,()=>{
      if (fileStatus!=="READ_ERROR") fileStatus="MISSING";
    }).catch(error => {
      if (error.code !== "ENOENT") { fileStatus="READ_ERROR"; throw error; }
      return [];
    })));
    const files = sets.flat().sort((a, b) => a.updated - b.updated);

    for (const file of files) {
      // Wait until Steam/the game has finished publishing the pair.
      if (Date.now() - Math.max(file.updated, file.modified) < 2000) continue;
      const fingerprint = JSON.stringify([file.updated, file.modified, file.size]);
      const tracked = getFile.get(file.save);
      if (tracked?.fingerprint === fingerprint && branches.byId(tracked.checkpoint)) {
        if (fileStatus==="NOT_TESTED") fileStatus="OK";
        continue;
      }
      if (record && observations.at(-1)?.session === record.session &&
          record.at <= Math.max(file.updated,file.modified) && Date.now()-file.updated < 15000) continue;
      try {
        const [description, compressed] = await Promise.all([readFile(file.descriptor), readFile(file.save)]);
        const [descriptorStat, saveStat] = await Promise.all([stat(file.descriptor), stat(file.save)]);
        if (descriptorStat.mtimeMs !== file.updated || saveStat.mtimeMs !== file.modified || saveStat.size !== file.size) continue;
        const id = createHash("sha256").update(compressed).digest("hex");
        if (!branches.byId(id)) {
          const saved = await parseSave(file, description, compressed);
          const run = branches.get(record);
          const prior = branches.head(run,record);
          const before = observations.findLast(o => o.at <= Math.min(saved.writtenAt,file.updated,file.modified));
          const after = observations.find(o => o.at > Math.max(file.updated,file.modified));
          const belongs = run && before?.session === run.id && (!prior || prior.updated < file.updated) &&
            observedWrite(saved,file,before,after,prior && checkpoint(prior.id));
          const parent = belongs && prior ? prior : null;
          trackWorkshops(saved, parent && checkpoint(parent.id));
          const blob = encode(saved);
          db.exec("BEGIN IMMEDIATE");
          try {
            if (getCheckpoint.get(id)) updateCheckpoint.run(blob,id);
            else addCheckpoint.run(id,null,null,saved.day,file.updated,blob);
            branches.add(id,loadToken(compressed),belongs ? run : null,parent);
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
          cache.delete(id);
        }
        setFile.run(file.save, fingerprint, id);
        if (fileStatus==="NOT_TESTED") fileStatus="OK";
      } catch (error) {
        fileStatus="READ_ERROR";
        if (!failed.has(fingerprint)) console.error("Save history:", file.save, error.message);
        failed.add(fingerprint);
      }
    }
  }

  function schedule(action) {
    const work = queue.then(action);
    queue = work.catch(() => {});
    return work;
  }

  // Called inside the archive queue. Never enqueue another action from here.
  async function indexSnapshot(data, record) {
    if (record && branches.get(record)) observe(data,record);
    await ingest([saveDirectory],record);
    if (record) observe(data,record);
    else if (data) observations.length = 0;
  }

  function collect() {
    return schedule(async () => {
      const data = await snapshot();
      await indexSnapshot(data, data && liveRecord(data));
      return data;
    });
  }

  function settlementOrder(data, detail) {
    const record = liveRecord(data);
    const run = branches.get(record);
    if (!run) return data.regions;
    data.campaign = run.campaign;
    const loaded = branches.byId(run.parent);
    // Export timestamps have second precision. Drop the whole second of the save.
    if (loaded?.run) loaded.updated = Math.floor(checkpoint(loaded.id).writtenAt / 1000)*1000 - 1;
    const head = branches.head(run,record);
    const dates = head && checkpoint(head.id)?.settlementDays;
    const observed = new Map(getSettlements.all(run.id).map(entry => [entry.region, entry]));
    const first = getFirstSample.get(run.id);
    const initialTowns = first ? JSON.parse(first.towns) : [];
    const initialNames = new Map(initialTowns.map(town => [town.id, town.name]));
    const saved = head && checkpoint(head.id);
    const damaged = (data.mine_collapses ?? []).filter(e=>e.location && [7,52].includes(e.kind));
    for (const e of damaged) {
      const key = e.location.slice(e.region_id.length+1);
      e.events = journal.history(record,e.region_id,key,loaded);
      const prior = saved?.facilities?.find(b=>b.kind===e.kind && b.key===key);
      if (prior) {
        e.crew = prior.diagnostics?.crew;
        e.item = prior.recipes[0]?.output;
        e.savedDay = saved.day;
      }
    }
    return data.regions.map(region => {
      if (!region.settled) return region;
      const seen = observed.get(region.id);
      const names = [region.name, initialNames.get(region.id)];
      const savedName = dates && names.find(name => name !== undefined && Object.hasOwn(dates, name));
      const limits = saved?.productionLimits?.[savedName ?? region.name];
      // Older saves can still be inspected with their date. Alerts below stay freshness-gated.
      if (detail?.id === region.id && saved && saved.day <= record.day) {
        if (detail.kind) {
          const towns = new Map(data.regions.map(r => [r.id, saved.names.includes(r.name) ? r.name : initialNames.get(r.id)]));
          const known = damaged.filter(e=>saved.facilities?.some(b=>b.kind===e.kind &&
            e.location===e.region_id+":"+b.key));
          detail.result = facilityDetails(saved,towns.get(region.id),detail.kind,[...(data.buildings ?? []),...known],towns);
          if ([7,52].includes(detail.kind) && detail.result) {
            for (const shop of detail.result.shops) {
              const location = region.id+":"+shop.key;
              const live = data.buildings?.find(b=>b.kind===shop.kind && b.location===location);
              shop.maintenance = mineStatus(live);
              shop.liveOutput = liveOutput(live,record.elapsed);
              shop.tasks = live?.tasks;
              shop.phase = known.find(e=>e.location===location)?.phase;
              shop.events = journal.history(record,region.id,shop.key,loaded);
              shop.staffedSince = journal.staffedSince(record,region.id,shop.key);
              shop.evidence = mineEvidence(saved,shop.region,shop);
            }
          }
        } else {
          const count = data.buildings?.filter(b => b.region_id === region.id && b.job === detail.job).length;
          detail.result = workshopDetails(saved, savedName ?? region.name, detail.job, count);
        }
        if (detail.result) detail.result.age = record.day - saved.day;
      }
      const recentMines = saved && saved.day<=record.day && record.day-saved.day<=30 ? saved.mines : null;
      for (const b of data.buildings ?? []) {
        if (b.region_id!==region.id || !b.location) continue;
        if (![7,52].includes(b.kind)) {
          const output = producerOutput(b,record.elapsed);
          if (output) b.live_output = output;
          if (!b.job) Object.assign(b,facilityAlert(b,region,output));
          continue;
        }
        const output = liveOutput(b,record.elapsed);
        if (output) b.live_output = output;
        Object.assign(b,mineAlert(b,region,record.elapsed,recentMines,limits));
        if (detail?.id===region.id && detail.kind===b.kind && !detail.result?.shops && output) {
          detail.result ??= {liveMines:[]};
          const key = b.location.split(":").slice(-2).join(":");
          detail.result.liveMines.push({key,liveOutput:output,maintenance:mineStatus(b),
            events:journal.history(record,region.id,key,loaded),staffedSince:journal.staffedSince(record,region.id,key)});
        }
      }
      const day = savedName === undefined ? seen?.settled_day : dates[savedName];
      if (day != null && seen && seen.settled_day !== day) confirmSettlement.run(day, run.id, region.id);
      const recent = saved && saved.day <= record.day && record.day - saved.day <= 30 ? saved : null;
      const workshop_alerts = workshopAlerts(recent, savedName ?? region.name, region, data.buildings ?? [], record.elapsed);
      return { ...region, workshop_alerts, settled_day: day ?? undefined, settlement_seen_at: seen?.seen_at };
    });
  }

  async function history(region, ids, data, metric) {
    const record = liveRecord(data);
    const run = branches.get(record);
    if (!run || data.regions.filter(r=>r.name===region).length !== 1) return { points:[] };
    const head = branches.head(run,record);
    const lineage = branches.path(head);
    const saved = head && checkpoint(head.id);
    const points = new Map();
    const put = (day, point) => points.set(day, { ...points.get(day), ...point });
    const regionId = data.regions.find(town => town.name === region)?.id;
    function addSamples(id, end) {
      for (const sample of getSamples.all(id, end)) {
        const town = JSON.parse(sample.towns).find(town => town.id === regionId);
        const value = town && sampledValue(town, metric);
        if (Number.isFinite(value)) put(sample.day, { ...gameDate(sample.day), [metric]: value, source: "Live" });
      }
    }
    for (const entry of lineage) {
      const source = checkpoint(entry.id);
      if (metric) {
        // The daily row can be replaced after saving, even before the next game day.
        if (entry.run && entry.run !== run.id) addSamples(entry.run, entry.day - 1);
        if (metric === "wealth" && Number.isFinite(source.wealth?.[region])) put(entry.day, { ...gameDate(entry.day), wealth: source.wealth[region], source: "Save" });
      } else {
        for (const point of resourcePoints(source, region, ids)) {
          if (gameDay(point)>entry.day) continue;
          const available = Object.fromEntries(Object.entries(point).filter(([, value]) => value !== undefined));
          put(gameDay(point), available);
        }
      }
    }
    if (metric && run && regionId != null) addSamples(run.id, record.day);
    return {
      ...(metric && metric !== "wealth" ? {} : { name: saved?.name, savedAt: saved?.savedAt }),
      endDay: (metric ? record?.day : undefined) ?? saved?.day,
      points: [...points.entries()].sort(([a], [b]) => a - b).map(([, point]) => point)
    };
  }

  return {
    collect, history, settlementOrder,
    diagnostics: () => schedule(async () => {
      let raw;
      try { raw=JSON.parse(await readFile(snapshotPath,"utf8")); }
      catch (error) { return summary(undefined,[],Date.now(),error.code!=="ENOENT"); }
      if (raw?.schema_version!==2 || raw.status!=="live" || !Array.isArray(raw.regions)) return summary(raw);
      const rows=[];
      try {
        // A diagnostic request can beat the periodic collector to a new session.
        // Index the same export, keeping raw evidence intact for summary().
        const data=await snapshot(raw);
        const record=data && liveRecord(data);
        if (record && (lastSnapshot?.session!==record.session || lastSnapshot.at!==record.at)) {
          await indexSnapshot(data,record);
        }
        const run=branches.get(record);
        const head=branches.head(run,record);
        rows.push({id:"SAVE.identity",status:!run || (record.token && !run.parent) ? "BLOCKED" :
          run.parent || head ? "OK" : "NOT_TESTED"});
        rows.push({id:"HIST.samples",status:!run ? "BLOCKED" :
          currentSample.get(run.id,record.day) ? "OK" : "NOT_TESTED"});
        rows.push({id:"SAVE.history",status:!run ? "BLOCKED" : !head ? "NOT_TESTED" :
          head.campaign!==run.campaign ? "BLOCKED" : historyStatus(checkpoint(head.id))});
      } catch { rows.push({id:"SAVE.history",status:"READ_ERROR"}); }
      return summary(raw,[{id:"SAVE.file",status:fileStatus},...rows]);
    }),
    importSaves: directories => schedule(() => ingest(directories)),
    linkSaves: (olderPath, newerPath) => schedule(() => {
      const olderId = getFile.get(resolve(olderPath))?.checkpoint;
      const newerId = getFile.get(resolve(newerPath))?.checkpoint;
      const older = olderId && checkpoint(olderId), newer = newerId && checkpoint(newerId);
      if (!older || !newer || older.day >= newer.day || older.world !== newer.world ||
          !hasTowns(newer, Object.keys(older.wealth))) throw Error("Choose two imported saves from the same confirmed continuation");
      branches.link(olderId,newerId);
    }),
    close: () => db.close()
  };
}
