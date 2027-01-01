/** Pliki z danymi. Folder przychodzi z gałęzi „stan” i na końcu tam wraca. */
import fs from "node:fs";
import path from "node:path";

export const DATA = path.resolve(process.env.RADAR_DANE || "dane");
fs.mkdirSync(DATA, { recursive: true });
export function load(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8")); } catch { return fallback; } }
export function save(name, value) { const file = path.join(DATA, name); fs.writeFileSync(`${file}.nowy`, JSON.stringify(value)); fs.renameSync(`${file}.nowy`, file); }
export const log = (...parts) => console.log(`${new Date().toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw" })}  ${parts.map(part => part instanceof Error ? part.message : String(part)).join(" ")}`);
