import { lock, ready, unlock } from "./secret.mjs";
import { load, log, save } from "./store.mjs";

const defaults = { vapid: null, only_strong: false, upcoming: true, outside: false, roblox_only: true, ideas: [], watch: [], devices: [], done: [] };
function read() {
  const saved = load("prywatne.json", null);
  if (!ready || !saved) return {};
  try { return unlock(saved.dane, "ustawienia"); } catch { log("Nie mogę odczytać ustawień: sekret RADAR_KLUCZ jest inny niż wcześniej. Zaczynam od nowa, telefon trzeba podłączyć ponownie."); return {}; }
}
export const settings = { ...defaults, ...read() };
/** Klucz Gemini przychodzi wyłącznie z sekretu i nigdy nie trafia do pliku. */
export const gemini = { gemini: (process.env.GEMINI_API_KEY || "").trim(), model: "" };
export function keep() { if (ready) save("prywatne.json", { dane: lock(settings, "ustawienia") }); }
