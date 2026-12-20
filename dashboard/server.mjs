import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { dailyMetrics, openHistoryArchive } from "./archive.mjs";

const port = Number(process.env.MANOR_ANALYTICS_PORT ?? 47641);
const address = "127.0.0.1";
const allowedHosts = new Set([`${address}:${port}`, `localhost:${port}`]);
const snapshotPath = process.env.MANOR_ANALYTICS_EXPORT ??
  join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
    "ManorLords", "Saved", "manor-analytics.json");
const saveDirectory = process.env.MANOR_ANALYTICS_SAVES ?? join(dirname(snapshotPath), "SaveGames");
const archivePath = process.env.MANOR_ANALYTICS_HISTORY ?? join(dirname(snapshotPath), "manor-analytics-history.sqlite");
const archive = openHistoryArchive(archivePath, snapshotPath, saveDirectory);

if (process.argv[2] === "--import-history") {
  const directories = process.argv.slice(3);
  if (!directories.length) throw Error("Provide the directories containing save pairs");
  await archive.importSaves([...directories, saveDirectory]);
  archive.close();
  process.exit(0);
}
if (process.argv[2] === "--link-history") {
  const [older, newer] = process.argv.slice(3);
  if (!older || !newer) throw Error("Provide the older and newer imported .sav paths");
  await archive.linkSaves(older, newer);
  archive.close();
  process.exit(0);
}
const assets = new Map([
  ["/", ["../prototype/index.html", "text/html; charset=utf-8"]],
  ["/manifest.webmanifest", ["./manifest.webmanifest", "application/manifest+json"]],
  ["/icon-192.png", ["./icon-192.png", "image/png"]],
  ["/icon-512.png", ["./icon-512.png", "image/png"]],
]);

function respond(response, status, type, body) {
  response.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

const json = "application/json; charset=utf-8";
const server = createServer(async (request, response) => {
  if (!allowedHosts.has(request.headers.host) || request.headers["sec-fetch-site"] === "cross-site") {
    return respond(response, 403, json, '{"error":"Local access only"}');
  }
  if (request.method !== "GET") return respond(response, 405, json, '{"error":"GET required"}');
  const pathname = request.url.split("?")[0];
  if (pathname === "/api/diagnostics") {
    try { return respond(response,200,json,JSON.stringify(await archive.diagnostics())); }
    catch { return respond(response,503,json,'{"error":"Diagnostics unavailable"}'); }
  }
  if (pathname === "/api/workshops") {
    const query = new URLSearchParams(request.url.split("?")[1]);
    const field = query.has("kind") ? "kind" : "job";
    const value = Number(query.get(field));
    const detail = {id:query.get("region"), [field]:value};
    if (!detail.id || !Number.isInteger(value) || value < 1) return respond(response, 400, json, "{}");
    try {
      const data = await archive.collect();
      if (!data || !query.get("session") || data.calendar?.session !== query.get("session"))
        return respond(response, 409, json, "{}");
      archive.settlementOrder(data, detail);
      return respond(response, 200, json, JSON.stringify(detail.result ?? null));
    } catch {
      return respond(response, 503, json, "{}");
    }
  }
  if (pathname === "/api/history") {
    const query = new URLSearchParams(request.url.slice(pathname.length));
    const name = query.get("region");
    const metric = query.get("metric");
    const items = query.get("items")?.split(",") ?? [];
    if (!name || name.length > 200 || (metric !== null ? !dailyMetrics.has(metric) : (items.length === 0 || items.length > 80 ||
        items.some(item => !/^\d{1,3}$/.test(item) || Number(item) > 511)))) {
      return respond(response, 400, json, '{"error":"Choose a region and chart measure"}');
    }
    try {
      const snapshot = await archive.collect();
      if (!snapshot || !query.get("session") || snapshot.calendar?.session !== query.get("session"))
        return respond(response, 409, json, '{"points":[]}');
      if (!snapshot.regions.some(region => region.name === name)) return respond(response, 404, json, '{"error":"Region unavailable"}');
      const history = await archive.history(name, [...new Set(items.map(Number))], snapshot, metric);
      return respond(response, 200, json, JSON.stringify(history));
    } catch (error) {
      if (error.code === "ENOENT") return respond(response, 200, json, '{"points":[]}');
      return respond(response, 503, json, '{"error":"The save history could not be read"}');
    }
  }
  if (pathname === "/api/snapshot") {
    try {
      const snapshot = await archive.collect();
      if (!snapshot) return respond(response, 503, json, '{"error":"Waiting for game export"}');
      if (![1, 2].includes(snapshot?.schema_version) || !Array.isArray(snapshot.regions)) {
        return respond(response, 422, json, '{"error":"Unsupported export format"}');
      }
      try {
        snapshot.regions = archive.settlementOrder(snapshot);
        return respond(response, 200, json, JSON.stringify(snapshot));
      } catch (error) {
        console.error("Settlement order:", error.message);
      }
      return respond(response, 200, json, JSON.stringify(snapshot));
    } catch (error) {
      const message = error.code === "ENOENT" ? "Waiting for game export" : "Game export temporarily unavailable";
      return respond(response, 503, json, JSON.stringify({ error: message }));
    }
  }
  const asset = assets.get(pathname);
  if (!asset) return respond(response, 404, json, '{"error":"Not found"}');
  try {
    const [file, type] = asset;
    return respond(response, 200, type, await readFile(new URL(file, import.meta.url)));
  } catch {
    return respond(response, 500, json, '{"error":"Dashboard asset unavailable"}');
  }
});

function collectHistory() {
  archive.collect().catch(error => console.error("History archive:", error.message))
    .finally(() => setTimeout(collectHistory, 2000).unref());
}

collectHistory();
server.listen(port, address, () => console.log(`ManorAnalytics at http://${address}:${port}/`));
