/** Polecenia z telefonu. Strona nie ma własnego serwera, więc telefon zostawia je zaszyfrowane w kanale ntfy, a ja odbieram przy następnym sprawdzeniu. */
import { starters } from "./engine.mjs";
import { addDevice, notify } from "./push.mjs";
import { topic, unlock } from "./secret.mjs";
import { settings } from "./settings.mjs";
import { log } from "./store.mjs";

const NTFY = process.env.IR_NTFY || "https://ntfy.sh";
export async function readOrders() {
  const response = await fetch(`${NTFY}/${topic()}/json?poll=1&since=12h`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const orders = (await response.text()).split("\n").flatMap(line => { try { return [unlock(JSON.parse(line).message, "polecenie")]; } catch { return []; } }).filter(order => order.t > settings.orderAt && order.t < Date.now() + 10 * 60_000).sort((a, b) => a.t - b.t);
  for (const order of orders) {
    settings.orderAt = order.t;
    if (order.typ === "telefon") {
      const device = addDevice(order.subscription, order.name);
      if (device) device.hello = true; else log("Telefon podał niepełne dane powiadomień.");
    } else if (order.typ === "usun") settings.devices = settings.devices.filter(item => item.id !== order.id);
    else if (order.typ === "probne") notify({ title: "Próbne powiadomienie", body: "Tak będą wyglądać wiadomości o grach, które się wybijają.", game: 0, url: "", level: 1, tag: "test" }, String(order.id ?? ""));
    else if (order.typ === "ustaw") for (const name of ["only_strong", "upcoming", "outside", "ntfy_on"]) if (typeof order[name] === "boolean") settings[name] = order[name];
  }
  if (orders.length) log(`Polecenia z telefonu: ${orders.length}.`);
}
/** Pierwsza wiadomość na nowe urządzenie, z grami, które są teraz najmocniejsze. */
export function greet() {
  for (const device of settings.devices.filter(item => item.hello)) {
    delete device.hello;
    const top = starters().slice(0, 3).map(g => g.name).join(", ");
    notify({ title: "Powiadomienia działają", body: `${top ? `Teraz najmocniej: ${top}. ` : ""}Dam znać, gdy ruszy następna gra.`, game: 0, url: "", level: 1, tag: "test" }, device.id);
  }
}
