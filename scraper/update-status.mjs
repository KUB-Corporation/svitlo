import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const sourceUrl = process.env.STATUS_SOURCE_URL
  || "https://kub-corporation.github.io/svitlo-app/status.json";
const outputPath = resolve(process.env.STATUS_OUTPUT_PATH || "distribution/status.json");

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function recordsIn(payload) {
  const records = [];
  for (const key of ["today", "tomorrow", "yesterday"]) {
    if (isRecord(payload[key])) records.push(payload[key]);
  }
  if (isRecord(payload) && typeof payload.date === "string") records.push(payload);

  if (Array.isArray(payload.days)) {
    records.push(...payload.days.filter(isRecord));
  } else if (isRecord(payload.days)) {
    records.push(...Object.values(payload.days).filter(isRecord));
  }
  for (const [key, value] of Object.entries(payload)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && isRecord(value)) records.push(value);
  }
  return records;
}

function validateStatus(payload) {
  if (!isRecord(payload)) throw new TypeError("status.json root must be a JSON object.");
  const records = recordsIn(payload);
  if (records.length === 0) {
    throw new TypeError("status.json contains no dated schedule records.");
  }
  if (typeof payload.sourceStatus !== "string"
    && !records.some((record) => typeof record.sourceStatus === "string")) {
    throw new TypeError("status.json is missing sourceStatus.");
  }
  if (!records.some((record) => isRecord(record.queues))) {
    throw new TypeError("status.json contains no queue schedule objects.");
  }
}

const response = await fetch(sourceUrl, { cache: "no-store" });
if (!response.ok) throw new Error(`Schedule source returned HTTP ${response.status}.`);
const payload = await response.json();
validateStatus(payload);

const content = `${JSON.stringify(payload, null, 2)}\n`;
await mkdir(dirname(outputPath), { recursive: true });

let existing = "";
try {
  existing = await readFile(outputPath, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

if (existing !== content) {
  const temporaryPath = `${outputPath}.tmp`;
  await writeFile(temporaryPath, content, "utf8");
  await rename(temporaryPath, outputPath);
  console.log(`Updated ${outputPath} from ${sourceUrl}.`);
} else {
  console.log(`No schedule changes from ${sourceUrl}.`);
}
