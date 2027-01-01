import { randomBytes } from "node:crypto";
import { lock, ready, unlock } from "./secret.mjs";
import { load, log, save } from "./store.mjs";

const defaults = { vapid: null, ntfy: "", ntfy_on: false, only_strong: false, upcoming: true, outside: false, devices: [], orderAt: 0 };
function read() {
  const saved = load("prywatne.json", null);
  if (!ready || !saved) return {};
  try { return unlock(saved.dane, "ustawienia"); } catch { log("Nie mogę odczytać ustawień: sekret RADAR_KLUCZ jest inny niż wcześniej. Zaczynam od nowa, telefon trzeba podłączyć ponownie."); return {}; }
}
export const settings = { ...defaults, ...read() };
settings.ntfy ||= `incremental-${randomBytes(9).toString("hex")}`;
/** Klucz Gemini przychodzi wyłącznie z sekretu i nigdy nie trafia do pliku. */
export const gemini = { gemini: (process.env.GEMINI_API_KEY || "").trim(), model: "" };
export function keep() { if (ready) save("prywatne.json", { dane: lock(settings, "ustawienia") }); }
