import { createHash } from "node:crypto";

// Lua reads a bounded amount on the game thread. The index resolves this hint
// to exactly one SHA-256 of a complete, decoded save, never to a slot name.
export function loadToken(bytes) {
  const n = bytes.length;
  return [n, ...[0, Math.floor(n / 2), n - 32].map(i => bytes.toString("hex", i, i + 32))].join(":");
}

export function siteKeys(snapshot) {
  return [...new Set([...(snapshot.buildings ?? []), ...(snapshot.map_sites ?? [])]
    .filter(b => b.kind && b.location)
    .map(b => b.kind + ":" + b.location.split(":").slice(-2).join(":")))];
}

function sameClock(saved, record) {
  return saved.day - saved.clock.daysTotal === record.day - record.elapsed;
}

// A newly written file must be bracketed by observations of the same session.
// Files copied in while offline and files discovered during a switch stay detached.
export function observedWrite(saved, file, before, after, prior) {
  if (!before || !after || before.session !== after.session || after.at - before.at > 15000 ||
      !Number.isFinite(saved.writtenAt) || saved.writtenAt < before.at ||
      Math.abs(file.updated-saved.writtenAt) > 15000 ||
      Math.min(file.updated, file.modified) < before.at ||
      Math.max(file.updated, file.modified) >= after.at ||
      !sameClock(saved, before) || !sameClock(saved, after) ||
      saved.day < before.day || saved.day > after.day ||
      (prior && prior.world !== saved.world)) return false;
  const sites = new Set(saved.sites);
  return [before, after].some(r => r.day === saved.day && r.towns.length &&
    r.towns.every(t => Number.isFinite(t.wealth) && saved.wealth[t.name] === t.wealth) &&
    r.sites.length && r.sites.every(key => sites.has(key)));
}

// Legacy checkpoints may have guessed parents and workshop durations. Keep the
// old database intact, but only traverse edges recorded by this version.
export function lineageStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS save_links (
      id TEXT PRIMARY KEY, token TEXT NOT NULL, campaign TEXT NOT NULL, parent TEXT, run TEXT
    );
    CREATE INDEX IF NOT EXISTS save_token ON save_links(token);
    CREATE TABLE IF NOT EXISTS session_sources (
      session TEXT PRIMARY KEY, digest TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions_v2 (
      id TEXT PRIMARY KEY, parent TEXT, campaign TEXT NOT NULL, first_day INTEGER NOT NULL,
      started INTEGER NOT NULL, offset INTEGER NOT NULL
    );
  `);
  const select = `SELECT c.id, l.parent, l.run, c.day, c.updated, l.campaign
    FROM checkpoints c JOIN save_links l ON l.id=c.id`;
  const byToken = db.prepare(select + " WHERE l.token=?");
  const byId = db.prepare(select + " WHERE c.id=?");
  const byRun = db.prepare(select + " WHERE l.run=? AND c.day<=? AND c.updated<=? ORDER BY c.updated DESC LIMIT 1");
  const session = db.prepare("SELECT * FROM sessions_v2 WHERE id=?");
  const source = db.prepare("SELECT digest FROM session_sources WHERE session=?");
  const remember = db.prepare("INSERT OR IGNORE INTO session_sources VALUES(?,?)");
  const validToken = token => token==null || (typeof token==="string" && token.length>0 && token.length<=256);
  const digest = token => createHash("sha256").update(token ?? "").digest("hex");
  const start = db.prepare("INSERT INTO sessions_v2 VALUES(?,?,?,?,?,?)");
  const insert = db.prepare("INSERT INTO save_links VALUES(?,?,?,?,?)");
  const manual = db.prepare("UPDATE save_links SET parent=?,campaign=? WHERE id=? AND parent IS NULL AND run IS NULL");
  function get(record) {
    if (!record) return;
    if (!validToken(record.token)) return;
    const run = session.get(record.session);
    const original = source.get(record.session);
    if (original && original.digest!==digest(record.token)) return;
    if (run?.parent) {
      const matches = typeof record.token==="string" ? byToken.all(record.token) : [];
      if (matches.length!==1 || matches[0].id!==run.parent) return;
    }
    if (run && record.day >= run.first_day && run.offset === record.day-record.elapsed && record.at >= run.started) return run;
  }
  function begin(record, checkpoint) {
    if (session.get(record.session)) {
      const existing=get(record);
      if (existing) remember.run(record.session,digest(record.token));
      return existing;
    }
    if (!validToken(record.token)) return;
    const matches = typeof record.token === "string" && record.token ? byToken.all(record.token) : [];
    const match = matches.length === 1 && matches[0];
    const parent = match && match.day <= record.day && match.updated <= record.at + 999 &&
      sameClock(checkpoint(match.id),record) ? match : null;
    const campaign = parent?.campaign ?? createHash("sha256").update("session:" + record.session).digest("hex");
    remember.run(record.session,digest(record.token));
    start.run(record.session, parent?.id ?? null, campaign, record.day, record.at, record.day-record.elapsed);
    return get(record);
  }
  function head(run, record) {
    if (!run) return;
    return byRun.get(run.id, record.day, record.at) ?? (run.parent ? byId.get(run.parent) : undefined);
  }
  function path(head) {
    const result = [];
    const seen = new Set();
    for (let e = head; e && e.campaign === head.campaign && !seen.has(e.id);) {
      result.push(e);
      seen.add(e.id);
      const parent = e.parent && byId.get(e.parent);
      if (!parent || parent.day > e.day) break;
      e = parent;
    }
    return result.reverse();
  }
  return { get, begin, head, path, byId: id => id && byId.get(id),
    add(id, token, run, parent) {
      insert.run(id, token, run?.campaign ?? id, parent?.id ?? null, run?.id ?? null);
    },
    link(older, newer) {
      const parent = byId.get(older);
      if (!parent || !manual.run(older,parent.campaign,newer).changes) throw Error("Cannot replace an established branch");
    }
  };
}
