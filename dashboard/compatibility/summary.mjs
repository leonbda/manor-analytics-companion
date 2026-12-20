import { diagnose } from "./validate.mjs";
import { registry } from "./registry.mjs";

const signals=new Map(registry.map(s=>[s.id,s]));
const skip=new Set(["NOT_APPLICABLE","NOT_TESTED"]);
export function summary(data,archiveRows=[],now=Date.now(),readError=false) {
  const waiting=!readError && (data===undefined || data?.status==="waiting" && data.schema_version===2);
  const rows=readError ? [{id:"SYS.export",status:"READ_ERROR"}] :
    waiting ? [{id:"SYS.world",status:"NOT_TESTED"}] : diagnose(data);
  const invalid=rows.some(r=>r.id==="SYS.export");
  const time=typeof data?.updated_at==="string" ? Date.parse(data.updated_at) : NaN;
  if (!waiting && !invalid) {
    rows.push({id:"SYS.freshness",status:!Number.isFinite(time)?"MISSING":Math.abs(now-time)>8000?"STALE":"OK"});
    rows.push(...archiveRows);
  }
  const counts={passed:0,skipped:0,failed:0};
  const groups=new Map();
  for (const {id,status} of rows) {
    if (status==="OK") {counts.passed++;continue;}
    if (skip.has(status)) counts.skipped++;
    else counts.failed++;
    if (status==="NOT_APPLICABLE" || waiting) continue;
    const signal=signals.get(id);
    const key=id+" "+status;
    const group=groups.get(key) ?? {id,status,count:0,expected:signal?.type ?? "live schema 2 export",
      impact:signal?.consumers.join(", ") ?? "dashboard updates"};
    group.count++;
    groups.set(key,group);
  }
  const state=waiting?"Waiting for game":invalid?"Incompatible":counts.failed?"Partial compatibility":"Untested version";
  const issues=[...groups.values()].sort((a,b)=>Number(skip.has(a.status))-Number(skip.has(b.status)));
  const checked=new Date(now).toISOString();
  const schema=Number.isSafeInteger(data?.schema_version)?data.schema_version:"unknown";
  const exported=Number.isFinite(time)?new Date(time).toISOString():"unavailable";
  // Never serialize the raw diagnostics, paths, values, names or tokens.
  const report=["ManorAnalytics · "+state,"Checked "+checked,"Export "+exported,
    "Schema "+schema+" · Game build, mod and UE4SS versions unverified",
    counts.passed+" passed · "+counts.skipped+" skipped · "+counts.failed+" failed",
    ...issues.map(i=>i.id+" ×"+i.count+" · "+i.status+" · Expected "+i.expected+" · Affects "+i.impact)].join("\n");
  return {state,checked,exported,schema,counts,issues,report};
}
