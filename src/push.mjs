/** Powiadomienia: prosto na telefon (Web Push), a na życzenie także przez aplikację ntfy. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as webpush from "web-push";
import { ready } from "./secret.mjs";
import { keep, settings } from "./settings.mjs";
import { log } from "./store.mjs";

const NTFY = process.env.IR_NTFY || "https://ntfy.sh", OUTBOX = path.join(process.env.RUNNER_TEMP || "/tmp", "radar-do-wyslania.json");
if (ready && !settings.vapid) settings.vapid = webpush.generateVAPIDKeys();

export function addDevice(input, name) {
  const endpoint = String(input?.endpoint ?? ""), p256dh = String(input?.keys?.p256dh ?? ""), auth = String(input?.keys?.auth ?? "");
  if (!/^https:\/\/[\w.-]+\.(apple\.com|googleapis\.com|mozilla\.com|windows\.com)\//.test(endpoint) || endpoint.length > 1000 || !/^[\w-]{80,100}=*$/.test(p256dh) || !/^[\w-]{20,30}=*$/.test(auth)) return null;
  const device = { id: createHash("sha256").update(endpoint).digest("hex").slice(0, 12), name: String(name ?? "").replace(/[^\p{L}\p{N} .,()-]/gu, "").slice(0, 40) || "Urządzenie", endpoint, keys: { p256dh, auth }, added: Date.now(), ok: 0, failures: 0 };
  settings.devices = [device, ...settings.devices.filter(item => item.id !== device.id)].slice(0, 10);
  return device;
}

/** Wiadomości czekają, aż nowa wersja strony będzie opublikowana. Dzięki temu dotknięcie powiadomienia otwiera gotową kartę gry. */
const waiting = [];
export const notify = (message, only = "") => { waiting.push({ message, only }); };
export const pack = () => fs.writeFileSync(OUTBOX, JSON.stringify(waiting));

async function one({ message, only }) {
  let accepted = 0;
  await Promise.all(settings.devices.filter(item => !only || item.id === only).map(async device => {
    try {
      await webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify(message), {
        TTL: 12 * 3600, urgency: "high", timeout: 15_000, vapidDetails: { subject: "https://github.com/bananbezskory-netizen/incremental-radar", publicKey: settings.vapid.publicKey, privateKey: settings.vapid.privateKey },
      });
      Object.assign(device, { ok: Date.now(), failures: 0 });
      accepted++;
    } catch (error) {
      device.failures++;
      log("Telefon nie przyjął powiadomienia, kod", error.statusCode ?? error.message);
      if (error.statusCode === 404 || error.statusCode === 410 || device.failures > 40) device.gone = true;
    }
  }));
  settings.devices = settings.devices.filter(item => !item.gone);
  if (settings.ntfy_on && !only) {
    try {
      const response = await fetch(NTFY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: settings.ntfy, title: message.title, message: message.body, priority: message.level >= 2 ? 4 : 3, ...(message.url ? { click: message.url } : {}) }), signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      accepted++;
    } catch (error) { log("ntfy", error); }
  }
  return accepted;
}
export async function sendAll() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(OUTBOX, "utf8")); } catch { /* nie ma nic do wysłania */ }
  let accepted = 0;
  for (const item of list) accepted += await one(item);
  fs.rmSync(OUTBOX, { force: true });
  log(`Powiadomienia: ${list.length} do wysłania, przyjęte: ${accepted}, urządzeń: ${settings.devices.length}.`);
  keep();
}
