/** Porównanie ze sklepem Robloksa: które pomysły są wolne i czy ktoś nie zaczyna robić tego, czego pilnuje właściciel. */
import { notify } from "./push.mjs";
import { charts, check, checkMany, fit, over, readCharts, report, rival, settle, start } from "./roblox.mjs";
import { gamers, timely } from "./rules.mjs";
import { settings } from "./settings.mjs";
import { log } from "./store.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Jedno zdanie o sytuacji na Robloksie do powiadomienia. */
export function shout(rb) {
  if (!rb) return "";
  const top = rival(rb);
  if (rb.status === "wolne") return "Na Robloksie nie ma takiej gry.";
  if (rb.status === "start") return top.playing < 5 ? "Na Robloksie są tylko kopie bez graczy." : `Na Robloksie najlepsza podobna ma ${gamers(top.playing)}.`;
  return `Na Robloksie już jest: ${top.name} (${gamers(top.playing)}).`;
}

/** Gra spoza Steama: nowa, w pierwszej dziesiątce i z tematem, który działa na Robloksie. */
export const worth = (item, own, now = Date.now()) => own?.fit >= 58 && item.rank <= 10 && (!item.added || now - item.added < 30 * DAY);

/** Zmiany, o których warto powiedzieć, gdy ktoś pilnuje pomysłu. */
function news(before, after, now) {
  if (!before) return null;
  const old = new Set(before.known ?? []), fresh = after.list.find(item => item.near === 2 && !old.has(item.id) && item.playing >= 15 && now - item.created < 30 * DAY);
  if (["wolne", "start"].includes(before.status) && after.status === "zajete") return { title: "Ktoś zajął Twój pomysł", item: after.list[0] };
  return fresh ? { title: "Nowa podobna gra na Robloksie", item: fresh } : null;
}
const tell = (found, name, game) => notify({ title: found.title, body: `${found.item.name}: ${gamers(found.item.playing)} teraz. Pilnujesz pomysłu „${name}”.`, game, url: `https://www.roblox.com/games/${found.item.place}`, level: 2 });

export async function scout(games, outside, out, now, quick) {
  for (const entry of [...games, ...Object.values(out), ...settings.ideas]) settle(entry.rb);
  const begun = Date.now(), watch = new Set(settings.watch), jobs = [];
  const wait = g => watch.has(g.id) ? 50 * 60_000 : g.rb?.status === "zajete" ? 8 * HOUR : 3 * HOUR;
  const due = games.filter(g => !g.parent && (watch.has(g.id) || timely(g, now)) && (!g.rb || (!quick && now - g.rb.at > wait(g)) || (quick && g.rb.turn < 3))), urgent = g => (!g.rb && g.level > 0 ? 4 : 0) + (watch.has(g.id) ? 2 : 0) + (!g.rb ? 1 : 0);
  due.sort((a, b) => urgent(b) - urgent(a) || (a.rb?.at ?? 0) - (b.rb?.at ?? 0) || b.fit * (b.mom + 10) - a.fit * (a.mom + 10));
  for (const idea of settings.ideas.filter(item => !item.rb || (!quick && now - item.rb.at > 50 * 60_000))) jobs.push(async () => { const before = idea.rb, after = await check(idea.text, "", before, now, !before); if (!after) return; idea.rb = after; const found = news(before, after, now); if (found) tell(found, idea.text, 0); });
  for (const g of due) jobs.push(async () => { const before = g.rb, after = await check(g.name, g.ed || "", before, now, !before && g.level > 0); if (!after) return; g.rb = after; const found = watch.has(g.id) && news(before, after, now); if (found) tell(found, g.name, g.id); });
  if (!quick) for (const item of outside.filter(entry => !entry.steam && out[entry.key])) {
    const own = Object.assign(out[item.key], fit({ name: item.name, desc: item.desc }, {}));
    if (worth(item, own, now) && (!own.rb || now - own.rb.at > 6 * HOUR)) jobs.push(async () => { own.rb = await check(item.name, item.desc, own.rb, now) ?? own.rb; });
  }
  start(quick ? 60_000 : 130_000);
  if (!quick || !charts.list.length) await readCharts().catch(error => log("Listy Robloksa:", error));
  if (!jobs.length) return;
  let done = 0;
  await checkMany(jobs.map(job => async () => { if (!over()) { await job(); done++; } }));
  log(`Roblox: ${done} z ${jobs.length} pomysłów w ${Math.round((Date.now() - begun) / 1000)} s, ${report()}.`);
}
