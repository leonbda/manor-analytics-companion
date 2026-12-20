import { readFileSync } from "node:fs";
import { diagnose } from "./validate.mjs";
import { registry } from "./registry.mjs";

export function formatReport(rows) {
  return rows.map(({id,region,status,path,expected,actual,value}) => {
    const signal = registry.find(item => item.id === id);
    return [
      id, region == null ? "" : `region[${region}]`, status, path,
      status === "NOT_APPLICABLE" ? "" : status === "OK" ? value === undefined ? "" : String(value) : [
        expected && `expected ${expected}`, actual && `got ${actual}`,
        signal && `affected: ${signal.consumers.join(", ")}`
      ].filter(Boolean).join(", ")
    ].filter(Boolean).join(" ");
  }).join("\n");
}

if (import.meta.main) {
  try {
    const rows = diagnose(JSON.parse(readFileSync(process.argv[2] ?? 0, "utf8").replace(/^\uFEFF/, "")));
    console.log(formatReport(rows));
    if (rows.some(row => !["OK","NOT_APPLICABLE"].includes(row.status))) process.exitCode = 1;
  } catch {
    console.error("SYS.export READ_ERROR Cannot read snapshot JSON");
    process.exitCode = 2;
  }
}
