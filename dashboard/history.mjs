import { validDate, validAmounts } from "./compatibility/context.mjs";
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

const maxSaveSize = 250_000_000;
const tradepoint = 255;
const tradeFields = ["internalImport", "externalImport", "internalExport", "externalExport"];
export const gameDay = ({ year, day }) => (year - 1) * 365 + day;

export function gameDate(serial) {
  const day = (serial - 1) % 365 + 1;
  return { year: Math.floor((serial - 1) / 365) + 1, month: new Date(Date.UTC(2001, 0, day)).getUTCMonth() + 1, day };
}

function readName(data, position) {
  const length = data.readInt32LE(position);
  const wide = length < 0;
  const end = position + 4 + Math.abs(length) * (wide ? 2 : 1);
  if (!length || Math.abs(length) > 1024 || end > data.length) throw Error("Invalid save name");
  return [data.toString(wide ? "utf16le" : "utf8", position + 4, end - (wide ? 2 : 1)), end];
}

function readType(data, position, depth = 0) {
  const [name, next] = readName(data, position);
  const children = data.readUInt32LE(next);
  if (children > 4 || depth > 4) throw Error("Unsupported save type");
  let end = next + 4;
  for (let i = 0; i < children; i++) end = readType(data, end, depth + 1)[1];
  return [name, end];
}

function readTag(data, position, limit) {
  const [name, next] = readName(data, position);
  if (name === "None") return { name, end: next };
  const [type, header] = readType(data, next);
  const start = header + 5;
  const end = start + data.readUInt32LE(header);
  const flags = data[header + 4];
  // The binary payload and a true BoolProperty use inline flags without extra header bytes.
  if ((flags !== 0 && flags !== 8 && !(flags === 16 && type === "BoolProperty")) || end > limit) {
    throw Error("Unsupported save property");
  }
  return { name, type, start, end, flags };
}

function findTag(data, name, type) {
  const needle = Buffer.from(name + "\0");
  let position = -1;
  while ((position = data.indexOf(needle, position + 1)) !== -1) {
    if (position < 4 || data.readUInt32LE(position - 4) !== needle.length) continue;
    try {
      const property = readTag(data, position - 4, data.length);
      if (property.type === type) return property;
    } catch { /* Continue if the name occurred inside another property. */ }
  }
}

function readCounts(data, property) {
  const { start, end } = property;
  const count = data.readUInt32LE(start + 4);
  if (data.readUInt32LE(start) !== 0 || start + 8 + count * 8 !== end) throw Error("Invalid resource counts");
  const counts = new Map();
  for (let i = start + 8; i < end; i += 8) counts.set(data.readInt32LE(i), data.readInt32LE(i + 4));
  return counts;
}

function readDate(data, property) {
  const date = {};
  for (let offset = property.start; offset < property.end;) {
    const tag = readTag(data, offset, property.end);
    if (tag.name === "None") break;
    if (tag.type === "IntProperty") date[tag.name] = data.readInt32LE(tag.start);
    offset = tag.end;
  }
  if (!(date.Year > 0 && date.month >= 1 && date.month <= 12 && date.day >= 1 && date.day <= 366)) {
    throw Error("Invalid history date");
  }
  return { year: date.Year, month: date.month, day: date.day };
}

function readEntries(data, property) {
  const count = data.readUInt32LE(property.start);
  if (count > 3660) throw Error("Unexpected history length");
  const entries = [];
  let offset = property.start + 4;
  for (let i = 0; i < count; i++) {
    const entry = {};
    for (;;) {
      const tag = readTag(data, offset, property.end);
      offset = tag.end;
      if (tag.name === "None") break;
      if (tag.name === "Timestamp") entry.date = readDate(data, tag);
      if (["EndOfLogTotals", "Produced", "Consumed"].includes(tag.name)) entry[tag.name] = readCounts(data, tag);
    }
    if (entry.date) entries.push(entry);
  }
  if (offset !== property.end) throw Error("Invalid regional history");
  return entries.sort((a, b) => a.date.year - b.date.year || a.date.day - b.date.day);
}

export function readProductionLogs(data) {
  const property = findTag(data, "productionLogs", "ArrayProperty");
  const regions = new Map();
  if (!property) return regions;
  const count = data.readUInt32LE(property.start);
  if (count > 100) throw Error("Unexpected region count");
  let offset = property.start + 4;
  for (let i = 0; i < count; i++) {
    let name, entries;
    for (;;) {
      const tag = readTag(data, offset, property.end);
      offset = tag.end;
      if (tag.name === "None") break;
      if (tag.name === "regionName") [name] = readName(data, tag.start);
      if (tag.name === "EntriesForRegion") entries = readEntries(data, tag);
    }
    if (name && entries) regions.set(name, entries);
  }
  if (offset !== property.end) throw Error("Invalid production history");
  return regions;
}

export function readClock(data, offset) {
  const clock = {};
  for (const key of ["day", "Year", "daysTotal"]) {
    const tag = readTag(data, offset, data.length);
    // UE omits the default zero on the starting day (1 March).
    if (key === "daysTotal" && tag.name !== key && clock.Year === 1 && clock.day === 61 &&
        !findTag(data, "daysTotal", "IntProperty")) {
      clock.daysTotal = 0;
      break;
    }
    if (tag.name !== key || tag.type !== "IntProperty" || tag.end - tag.start !== 4) throw Error("Invalid save clock");
    clock[key] = data.readInt32LE(tag.start);
    offset = tag.end;
  }
  if (clock.day < 1 || clock.day > 365 || clock.Year < 1 || clock.daysTotal < 0) throw Error("Invalid save clock");
  return clock;
}

function readWorld(data) {
  const level = findTag(data, "LevelName", "StrProperty");
  const regionArray = findTag(data, "savedRegions", "ArrayProperty");
  if (!level || !regionArray) throw Error("Missing world data");

  const clock = readClock(data, level.end);

  const regionCount = data.readUInt32LE(regionArray.start);
  if (regionCount >= tradepoint) throw Error("Invalid region count");
  const names = [];
  const wealth = {};
  const settlementDays = Object.create(null);
  const productionLimits = Object.create(null);
  const centers = createHash("sha256");
  let offset = regionArray.start + 4;
  for (let index = 0; index < regionCount; index++) {
    let name, balance, settledDay, limits;
    let settled = false;
    for (;;) {
      const tag = readTag(data, offset, regionArray.end);
      offset = tag.end;
      if (tag.name === "None") break;
      if (tag.name === "CustomName" && tag.type === "StrProperty") [name] = readName(data, tag.start);
      if (tag.name === "Center") centers.update(data.subarray(tag.start, tag.end));
      if (tag.name === "productionLimits" && tag.type === "MapProperty") {
        try { limits = Object.fromEntries(readCounts(data, tag)); } catch { /* Skip unknown encodings. */ }
      }
      if (tag.name === "regionalWealth" && tag.type === "IntProperty") balance = data.readInt32LE(tag.start);
      if (tag.name === "isSettled" && tag.type === "BoolProperty") settled = tag.flags === 16;
      if (tag.name === "daySettled" && tag.type === "Int64Property" && tag.end - tag.start === 8) {
        const day = Number(data.readBigInt64LE(tag.start));
        if (Number.isSafeInteger(day) && day >= 0 && day <= clock.daysTotal) settledDay = day;
      }
    }
    names.push(name);
    if (name && limits) productionLimits[name] = limits;
    if (name && settled && Number.isInteger(balance)) {
      Object.defineProperty(wealth, name, { value: balance, enumerable: true, configurable: true });
    }
    if (name && settled && settledDay !== undefined) settlementDays[name] = settledDay;
  }
  if (offset !== regionArray.end) throw Error("Invalid saved regions");
  const setup = findTag(data, "gameSetup", "StructProperty");
  if (setup) centers.update(data.subarray(setup.start, setup.end));
  centers.update(readName(data, level.start)[0]);
  return { names, clock, wealth, settlementDays, productionLimits, world: centers.digest("hex") };
}

// A plot can retain production from its previous backyard extension.
export const workshopProducts = {
  10:[149,163], 11:[10], 16:[6,317,133,177,178], 20:[7,270,271], 22:[28,325,327],
  29:[320,332,333,334,335], 38:[170,172,326], 56:[164,273,293], 57:[205,206], 71:[348], 74:[323]
};

export const recipeOutput = {357:323,358:323,355:320,356:320,8:149,34:149};
const recipeInputs = {
  7:[17], 8:[148], 34:[12], 10:[4], 28:[29], 170:[33], 172:[5],
  325:[141], 327:[296], 348:[221,145], 355:[335,145], 356:[334,145], 357:[32,145], 358:[30,145],
  317:[35], 6:[35], 270:[17], 271:[17], 133:[17,35], 177:[35], 178:[17,35],
  164:[35], 273:[35], 293:[35], 205:[17], 206:[17,317], 163:[12]
};

function readReserves(data, tag) {
  if (!tag) return null;
  const result = {};
  let offset = tag.start + 8;
  if (data.readUInt32LE(tag.start) !== 0) return null;
  const count = data.readUInt32LE(tag.start + 4);
  for (let i = 0; i < count; i++) {
    const recipe = data.readInt32LE(offset);
    const limits = readTag(data, offset + 4, tag.end);
    if (limits.name !== "limitPerGoodType" || limits.type !== "MapProperty") return null;
    result[recipe] = Object.fromEntries(readCounts(data, limits));
    const end = readTag(data, limits.end, tag.end);
    if (end.name !== "None") return null;
    offset = end.end;
  }
  return offset === tag.end ? result : null;
}

// Fixed processes have no ActiveRecipes. Only show products confirmed in saves.
// Empty lists represent sources whose product depends on the deposit or crop.
export const processes = {
  4:[16], 7:[], 14:[9,330], 18:[17], 20:[5,33], 25:[6], 28:[4],
  31:[], 33:[], 35:[15,27], 36:[], 42:[15], 43:[35], 52:[], 59:[],
  69:[], 89:[216], 108:[269], 117:[283], 118:[329], 485:[141,142]
};
const processInputs = {
  17:[16], 5:[1], 33:[299], 6:[35], 4:[3], 148:[23], 12:[11],
  35:[14], 1:[217], 299:[298], 349:[350], 269:[146], 283:[27], 329:[15]
};

function readBuildingOutput(data, now, names) {
  function* records(tag, single = false) {
    let offset = tag.start;
    const count = single ? 1 : data.readUInt32LE(offset);
    if (!single) offset += 4;
    for (let i = 0; i < count; i++) {
      const fields = Object.create(null);
      for (;;) {
        const field = readTag(data, offset, tag.end);
        offset = field.end;
        if (field.name === "None") break;
        fields[field.name] = field;
      }
      yield fields;
    }
    if (offset !== tag.end) throw Error("Invalid building record");
  }
  const int = field => data.readInt32LE(field.start);
  const position = field => [0, 8].map(n => Math.floor(data.readDoubleLE(field.start + n))).join(":");
  const homes = new Map();
  const assignments = new Map();
  const reserves = new Map();
  let index = 0;
  for (const region of records(findTag(data, "savedRegions", "ArrayProperty"))) {
    const name = names[index++];
    try { reserves.set(name, readReserves(data, region.craftingConsumptionLimits)); }
    catch { reserves.set(name, null); }
    let familyId = 0;
    for (const family of records(region.workerFamilies)) {
      if (family.assignedToLocation) {
        const workplace = position(family.assignedToLocation);
        if (!assignments.has(workplace)) assignments.set(workplace, []);
        assignments.get(workplace).push({name, familyId, home:position(family.familyHomeLocation)});
      }
      familyId++;
      const key = position(family.familyHomeLocation);
      homes.set(key, homes.has(key) && homes.get(key) !== name ? null : name);
    }
  }
  const workshops = {};
  const mineCrews = new Map();
  function maintenance(tag) {
    if (!tag || int(tag) !== 0) return null;
    const values = {};
    let offset = tag.start + 8;
    for (let i=0; i<data.readUInt32LE(tag.start+4); i++) {
      const goods = readTag(data,offset,tag.end);
      if (goods.name !== "goodTypes" || int(goods)!==1) return null;
      const endKey = readTag(data,goods.end,tag.end);
      const value = readTag(data,endKey.end,tag.end);
      const endValue = readTag(data,value.end,tag.end);
      if (endKey.name!=="None" || endValue.name!=="None" || value.name!=="DurabilityLeft") return null;
      values[data.readInt32LE(goods.start+4)] = int(value);
      offset = endValue.end;
    }
    return offset===tag.end ? values : null;
  }
  const mines = {};
  const facilities = [];
  function inventoryOf(b) {
    const inventory = {};
    for (const entry of records(b.Inventory)) {
      const id = int(entry.Type);
      inventory[id] = (inventory[id] ?? 0) + int(entry.amt);
    }
    return inventory;
  }
  function facility(b, kind, key, families) {
    const workers = assignments.get(key) ?? [];
    const ids = new Set(Array.from({length:families}, (_,i) => data.readInt32LE(b.assignedFamilyIDs.start+4+4*i)));
    const region = families && workers.length === families && workers.every(w =>
      w.name === workers[0].name && ids.has(w.familyId)) ? workers[0].name : null;
    const products = new Set(processes[kind]);
    const output = [];
    let first = null, last = null;
    for (const log of records(b.productionLogMap)) {
      const item = int(log.ItemType);
      if (item === 257 || item === 261) continue; // Internal small logs and slag.
      for (const entry of records(log.productionTrackerEntries)) {
        // Mills date the same production one day later than regional Records.
        const day = Number(data.readBigInt64LE(entry.DayProduced.start)) - (kind === 20 ? 1 : 0);
        const quantity = int(entry.QuantityProduced);
        if (quantity <= 0 || day < 0 || day > now) continue;
        products.add(item);
        first = Math.min(first ?? day,day);
        last = Math.max(last ?? day,day);
        if (now-day < 365) output.push([now-day,item,quantity]);
      }
    }
    const state = b.paused.flags ? "Paused" : b.bIsBeingRebuilt?.flags ? "Rebuilding" :
      b.bHasSeasonalAssignment.flags ? "Seasonal" : !families ? "No families" : null;
    let diagnostics;
    if ([7,52].includes(kind)) {
      diagnostics = {crew:[], deliveries:[], tasks:[], durability:null};
      try { diagnostics.durability = maintenance(b.maintenanceTrackers); } catch { /* Optional save field. */ }
      if (region) for (const worker of workers) {
        mineCrews.set(worker.home + "/" + worker.familyId, {key, diagnostics, first:worker.familyId===[...ids][0]});
      }
    }
    return {kind, key, region, families, state, first, last, output, diagnostics, built:int(b.DayConstructionFinished),
      oxen:[4,18,69].includes(kind) && b.activeOxen ? int(b.activeOxen) : null,
      inventory:inventoryOf(b), recipes:[...products].map(id => ({id, output:id, inputs:processInputs[id] ?? []}))};
  }
  const sites = [];
  for (const b of records(findTag(data, "savedBuildings", "ArrayProperty"))) {
    const kind = int(b.bType);
    if (b.ownerPawnID && int(b.ownerPawnID) === 0 && b.transf) {
      const { Translation } = records(b.transf, true).next().value;
      if (Translation) sites.push(kind + ":" + position(Translation));
    }
    const job = b.artisanJob && int(b.artisanJob);
    const artisan = Object.hasOwn(workshopProducts, job);
    const producer = !artisan && Object.hasOwn(processes,kind) && int(b.ownerPawnID) === 0;
    if ((!producer && !artisan && ![7, 52].includes(kind)) || b.wasFullyConstructed.flags !== 16 || b.isBeingUpgraded.flags) continue;
    const { Translation } = records(b.transf, true).next().value;
    const key = position(Translation);
    const families = int(b.assignedFamilyIDs);
    if (producer) {
      try { facilities.push(facility(b,kind,key,families)); }
      catch { /* An unsupported detail must not disable mine or artisan alerts. */ }
    }
    if (!artisan && ![7,52].includes(kind)) continue;
    const state = b.paused.flags ? "Paused" : b.bHasSeasonalAssignment.flags ? "Seasonal" :
      !families ? "No families" : artisan && b.bIsBeingRebuilt?.flags ? "Rebuilding" :
      artisan && !int(b.ActiveRecipes) ? "No active recipes" : null;
    if (!artisan && state) continue;
    let products, recipes, inventory;
    if (artisan) {
      if (!homes.get(key) || int(b.ActiveRecipes) * 4 + 4 !== b.ActiveRecipes.end - b.ActiveRecipes.start) continue;
      const ids = Array.from({length: int(b.ActiveRecipes)}, (_, i) =>
        data.readInt32LE(b.ActiveRecipes.start + 4 + i * 4));
      const regionLimits = reserves.get(homes.get(key));
      recipes = ids.map(id => {
        const output = recipeOutput[id] ?? id;
        const reserve = regionLimits ? regionLimits[id] ?? {} : null;
        const inputs = [...new Set([...(recipeInputs[id] ?? []), ...Object.keys(reserve ?? {}).map(Number)])];
        return {id, output, inputs, reserve};
      });
      inventory = inventoryOf(b);
      products = recipes.map(r => r.output).filter(id => workshopProducts[job].includes(id));
      if (!products.length) products = workshopProducts[job];
    }
    let last = -1, item;
    const output = [];
    let first = Infinity;
    for (const log of records(b.productionLogMap)) {
      if (artisan && !workshopProducts[job].includes(int(log.ItemType))) continue;
      if (job === 29 && [333,334].includes(int(log.ItemType)) && !products.includes(int(log.ItemType))) continue;
      for (const entry of records(log.productionTrackerEntries)) {
        const day = Number(data.readBigInt64LE(entry.DayProduced.start));
        const quantity = int(entry.QuantityProduced);
        if (quantity <= 0 || day < 0 || day > now) continue;
        if (artisan) {
          first = Math.min(first, day);
          if (now - day < 365) output.push([now - day, int(log.ItemType), quantity]);
        }
        if (day > last) {
          last = day;
          item = int(log.ItemType);
        }
      }
    }
    if (artisan && last <= now) {
      workshops[key] = { region:homes.get(key), job, built:int(b.DayConstructionFinished), products,
        state, inactive:!!state, families, recipes, inventory, output, first:first === Infinity ? null : first,
        last:last >= 0 ? last : null, since:now };
    } else if (!artisan && last >= 0 && last <= now) mines[key] = { kind, item, days: now - last };
  }
  try {
    for (const unit of records(findTag(data,"savedUnits","ArrayProperty"))) {
      if (!unit.homePos || !unit.workerFamilyID || unit.dead?.flags) continue;
      const mine = mineCrews.get(position(unit.homePos) + "/" + int(unit.workerFamilyID));
      if (!mine || !unit.CustomName) continue;
      const name = readName(data,unit.CustomName.start)[0];
      if (mine.first && name) mine.diagnostics.crew.push(name);
      if (!unit.Task) continue;
      const task = records(unit.Task,true).next().value;
      if (task.Type) mine.diagnostics.tasks.push(int(task.Type));
      if (task.Type && int(task.Type)===22 && task.finalBuildingLocation &&
          position(task.finalBuildingLocation)===mine.key && [6,17].includes(int(task.resourceType))) {
        mine.diagnostics.deliveries.push({name, item:int(task.resourceType)});
      }
    }
  } catch { /* Missing unit data must not prevent production history imports. */ }
  return { sites, mines, workshops, workshopVersion:2, mineVersion:2, facilities, inputReserves:Object.fromEntries(reserves) };
}

function readTradeHistory(data, { names, clock }) {
  const tradeArray = findTag(data, "tradeLog", "ArrayProperty");
  if (!tradeArray) return;
  const count = data.readUInt32LE(tradeArray.start);
  if (!count || count > 100_000) return;
  let offset = tradeArray.start + 4;
  const rows = [];
  let firstDay = Infinity;
  for (let index = 0; index < count; index++) {
    const row = {};
    for (;;) {
      const tag = readTag(data, offset, tradeArray.end);
      offset = tag.end;
      if (tag.name === "None") break;
      if (tag.type === "ByteProperty" && tag.end - tag.start === 1) row[tag.name] = data.readUInt8(tag.start);
      if (tag.type === "IntProperty" && tag.end - tag.start === 4) row[tag.name] = data.readInt32LE(tag.start);
    }
    const { fromRegionIndex: from, toRegionIndex: to, goodType, goodAmt, daysTotal, priceTotal } = row;
    if (![from, to, goodType, goodAmt, daysTotal, priceTotal].every(Number.isInteger) ||
        [from, to].some(index => index !== tradepoint && index >= names.length) ||
        goodAmt < 0 || daysTotal < 0 || daysTotal > clock.daysTotal) return;
    firstDay = Math.min(firstDay, daysTotal);
    if (from !== to && (from === tradepoint || to === tradepoint || priceTotal > 0)) rows.push(row);
  }
  if (offset !== tradeArray.end) return;
  return { names, rows, clock, firstDay };
}

function appendTrade(points, history, region, ids) {
  const regionIndex = history?.names.indexOf(region) ?? -1;
  if (regionIndex < 0 || history.names.lastIndexOf(region) !== regionIndex) return;
  const byDay = new Map();
  for (const row of history.rows) {
    if (!ids.includes(row.goodType)) continue;
    const { fromRegionIndex: from, toRegionIndex: to } = row;
    const field = to === regionIndex ? (from === tradepoint ? "externalImport" : "internalImport") :
      from === regionIndex ? (to === tradepoint ? "externalExport" : "internalExport") : undefined;
    if (!field) continue;
    const totals = byDay.get(row.daysTotal) ?? {};
    totals[field] = (totals[field] ?? 0) + row.goodAmt;
    byDay.set(row.daysTotal, totals);
  }
  const { clock, firstDay } = history;
  for (const point of points) {
    const day = clock.daysTotal + (point.year - clock.Year) * 365 + point.day - clock.day;
    if (day < firstDay || day > clock.daysTotal) continue;
    const totals = byDay.get(day);
    for (const field of tradeFields) point[field] = totals?.[field] ?? 0;
  }
}

export async function discoverSaves(directory, missingPair = () => {}) {
  directory = resolve(directory);
  const files = await readdir(directory, { recursive: true });
  const names = new Set(files.map(name=>name.toLowerCase()));
  for (const file of files) {
    if (!/(?:^|[/\\])(?:autosave|saveGame_\d+)(?:_descr)?\.sav$/i.test(file)) continue;
    const pair = /_descr\.sav$/i.test(file) ? file.slice(0,-10)+".sav" : file.slice(0,-4)+"_descr.sav";
    if (!names.has(pair.toLowerCase())) missingPair();
  }
  const descriptors = files.filter(file => /(?:^|[/\\])(?:autosave|saveGame_\d+)_descr\.sav$/i.test(file));
  const candidates = await Promise.all(descriptors.map(async file => {
    const descriptor = join(directory, file);
    const save = descriptor.replace(/_descr\.sav$/i, ".sav");
    try {
      const [description, world] = await Promise.all([stat(descriptor), stat(save)]);
      return { descriptor, save, updated: description.mtimeMs, modified: world.mtimeMs, size: world.size };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }));
  return candidates.filter(Boolean).sort((a, b) => a.updated - b.updated);
}

export async function readSave(file, description, compressed) {
  const tag = findTag(description, "UncompressedSize", "IntProperty");
  const rawSize = tag && description.readInt32LE(tag.start);
  if (!rawSize || rawSize < 4 || rawSize > maxSaveSize || file.size > maxSaveSize) throw Error("Unsupported save size");
  const saveName = findTag(description, "saveName", "StrProperty") ?? findTag(description, "saveName", "NameProperty");
  const name = saveName ? readName(description, saveName.start)[0] : "";
  const { decompressUnsafe } = await import("ooz-wasm");
  const decoded = decompressUnsafe(compressed, rawSize);
  const data = Buffer.from(decoded.buffer, decoded.byteOffset, decoded.byteLength);
  if (data.toString("ascii", 0, 4) !== "GVAS") throw Error("Unsupported save format");
  const stamp = bytes => {
    const date = findTag(bytes, "date", "StructProperty");
    return date && date.end - date.start === 8 ? bytes.subarray(date.start, date.end).toString("hex") : null;
  };
  const date = stamp(data);
  if (!date || date !== stamp(description)) throw Error("Save and descriptor timestamps differ");
  // This build serializes the local wall clock in FDateTime ticks.
  const wall = new Date(Number(Buffer.from(date,"hex").readBigUInt64LE() / 10000n) - 62135596800000);
  const writtenAt = new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(),
    wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds(), wall.getUTCMilliseconds()).getTime();
  const world = readWorld(data);
  try { Object.assign(world, readBuildingOutput(data, world.clock.daysTotal, world.names)); }
  catch { world.mines = {}; world.workshops = {}; } // Keep stock history on unsupported building formats.
  let trade;
  try { trade = readTradeHistory(data, world); } catch { /* Older or unsupported trade records leave trade history unavailable. */ }
  const production = readProductionLogs(data);
  const regions = Object.fromEntries([...production].map(([region, entries]) => [region, entries.map(entry => {
    const fields = ["EndOfLogTotals", "Produced", "Consumed"];
    return { date: entry.date, ...Object.fromEntries(fields.filter(field => entry[field])
      .map(field => [field, Object.fromEntries(entry[field])])) };
  })]));
  return { ...world, name, regions, trade, writtenAt, day: gameDay({ year: world.clock.Year, day: world.clock.day }), savedAt: new Date(file.updated).toISOString() };
}

export function resourcePoints({ regions, trade, day: saveDay }, region, ids) {
  const source = regions && Object.hasOwn(regions, region) ? regions[region] : [];
  const points = (Array.isArray(source) ? source : []).filter(day=>validDate(day?.date)).map(day => {
    const sum = field => {
      if (!validAmounts(day[field])) return undefined;
      const amount = ids.reduce((total,id)=>total+(day[field][id] ?? 0),0);
      return Number.isSafeInteger(amount) ? amount : undefined;
    };
    const stock = sum("EndOfLogTotals");
    const produced = sum("Produced");
    const consumed = sum("Consumed");
    return { ...day.date, stock, produced, consumed };
  });
  if (trade && trade.names.includes(region)) {
    const existing = new Set(points.map(gameDay));
    const first = Math.max(1, saveDay + trade.firstDay - trade.clock.daysTotal);
    for (let serial = first; serial <= saveDay; serial++) {
      if (!existing.has(serial)) points.push(gameDate(serial));
    }
  }
  appendTrade(points, trade, region, ids);
  return points;
}
