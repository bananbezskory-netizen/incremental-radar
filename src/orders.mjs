/** Polecenia z telefonu. Strona nie ma własnego serwera, więc telefon otwiera na GitHubie gotowe zgłoszenie z zaszyfrowaną treścią. Liczą się tylko zgłoszenia właściciela. */
import fs from "node:fs";
import { starters } from "./engine.mjs";
import { addDevice, notify } from "./push.mjs";
import { unlock } from "./secret.mjs";
import { settings } from "./settings.mjs";
import { log } from "./store.mjs";

/** Plik z otwartymi zgłoszeniami przygotowuje wcześniejszy krok w radar.yml. */
export function readOrders() {
  const file = process.env.RADAR_ZGLOSZENIA;
  if (!file || !fs.existsSync(file)) return;
  const orders = JSON.parse(fs.readFileSync(file, "utf8")).flatMap(issue => { const text = /RADAR:([A-Za-z0-9_-]+)/.exec(issue.body ?? "")?.[1]; try { return text ? [unlock(Buffer.from(text, "base64url").toString("base64"), "polecenie")] : []; } catch { log(`Zgłoszenie #${issue.number} ma inny klucz, pomijam.`); return []; } })
    .filter(order => !settings.done.includes(order.id) && Math.abs(Date.now() - order.t) < 7 * 86400_000).sort((a, b) => a.t - b.t);
  for (const order of orders) {
    settings.done = [order.id, ...settings.done].slice(0, 60);
    if (order.typ === "telefon") {
      const device = addDevice(order.subscription, order.name);
      if (device) { device.hello = true; settings.devices = settings.devices.filter(item => !item.old); } else log("Telefon podał niepełne dane powiadomień.");
    } else if (order.typ === "usun") settings.devices = settings.devices.filter(item => item.id !== order.device);
    else if (order.typ === "probne") notify({ title: "Próbne powiadomienie", body: "Tak będą wyglądać wiadomości o grach, które się wybijają.", game: 0, url: "", level: 1, tag: "test" }, String(order.device ?? ""));
    else if (order.typ === "pomysl") { const text = String(order.text ?? "").replace(/[^\p{L}\p{N} '&,.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60); if (text && !settings.ideas.some(idea => idea.text.toLowerCase() === text.toLowerCase())) settings.ideas = [{ id: String(order.id), text, added: Date.now(), rb: null }, ...settings.ideas].slice(0, 20); }
    else if (order.typ === "pomysl-usun") settings.ideas = settings.ideas.filter(idea => idea.id !== order.idea);
    else if (order.typ === "pilnuj" && Number.isInteger(order.game)) settings.watch = [...new Set([order.game, ...settings.watch])].slice(0, 30);
    else if (order.typ === "nie-pilnuj") settings.watch = settings.watch.filter(id => id !== order.game);
    else if (order.typ === "ustaw") for (const name of ["only_strong", "upcoming", "outside", "roblox_only"]) if (typeof order[name] === "boolean") settings[name] = order[name];
  }
  if (orders.length) log(`Polecenia z telefonu: ${orders.length}.`);
}
/** Pierwsza wiadomość na nowe urządzenie, z grami, które są teraz najmocniejsze. */
export function greet() {
  for (const device of settings.devices.filter(item => item.note)) { notify({ game: 0, level: 1, tag: "nowa-strona", ...device.note }, device.id); delete device.note; }
  for (const device of settings.devices.filter(item => item.hello)) {
    delete device.hello;
    const top = starters().slice(0, 3).map(g => g.name).join(", ");
    notify({ title: "Powiadomienia działają", body: `${top ? `Teraz najmocniej: ${top}. ` : ""}Dam znać, gdy ruszy następna gra.`, game: 0, url: "", level: 1, tag: "test" }, device.id);
  }
}
