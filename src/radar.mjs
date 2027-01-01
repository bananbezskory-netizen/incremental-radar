/** Jedno uruchomienie na GitHubie: „sprawdz” czyta Steama i przygotowuje stronę, „wyslij” rozsyła powiadomienia po jej opublikowaniu. */
import fs from "node:fs";
import path from "node:path";
import { pickModel } from "./ai.mjs";
import { db, details, overview, run, scan } from "./engine.mjs";
import { greet, readOrders } from "./orders.mjs";
import { pack, sendAll } from "./push.mjs";
import { lock, ready } from "./secret.mjs";
import { gemini, keep, settings } from "./settings.mjs";
import { each } from "./steam.mjs";
import { log } from "./store.mjs";

const SITE = path.resolve(process.env.RADAR_STRONA || "strona");
async function check() {
  if (!ready) log("UWAGA: brak sekretu RADAR_KLUCZ. Sprawdzam gry, ale nie wysyłam powiadomień.");
  if (ready) await readOrders().catch(error => log("Nie udało się odebrać poleceń z telefonu:", error));
  if (gemini.gemini) try { gemini.model = await pickModel(gemini.gemini); } catch (error) { log("Gemini:", error); }
  const full = process.argv.includes("pelne") || !db.outside || Date.now() - (db.at ?? 0) >= 55 * 60_000;
  await run(!full);
  if (ready) greet();

  fs.rmSync(SITE, { recursive: true, force: true });
  fs.cpSync("docs", SITE, { recursive: true });
  fs.mkdirSync(path.join(SITE, "gra"), { recursive: true });
  const view = overview(), ids = new Set([...view.hot, ...view.upcoming, ...view.steady].map(g => g.id).concat(view.themes.flatMap(t => t.games), view.alerts.map(a => a.game)).filter(Boolean));
  await each([...ids], 4, async id => { const card = await details(id); if (card) fs.writeFileSync(path.join(SITE, "gra", `${id}.json`), JSON.stringify(card)); });
  fs.writeFileSync(path.join(SITE, "dane.json"), JSON.stringify(view));
  if (ready) {
    const { vapid, devices, ...rest } = settings;
    fs.writeFileSync(path.join(SITE, "prywatne.json"), JSON.stringify({ dane: lock({ ...rest, vapid: vapid.publicKey, gemini: gemini.model, devices: devices.map(({ id, name, added, ok }) => ({ id, name, added, ok })) }, "widok") }));
  }
  keep();
  pack();
  log(`Strona: ${view.hot.length} gier w ruchu, ${view.upcoming.length} przed premierą, ${ids.size} kart. ${scan.error}`);
}
await (process.argv[2] === "wyslij" ? sendAll() : check());
process.exit(0);
