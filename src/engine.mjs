/** Sprawdzanie Steama: pełne co godzinę, szybkie (nowości i gry już w ruchu) pomiędzy nimi. */
import { describe } from "./ai.mjs";
import { outside, readOutside } from "./outside.mjs";
import { notify } from "./push.mjs";
import { scout, shout, worth } from "./market.mjs";
import { charts, fit, learn, rival } from "./roblox.mjs";
import { isChance, judge, momentum, plural, since, themes, usual } from "./rules.mjs";
import { cards, daily, each, english, fresh, net, players, search, tagNames } from "./steam.mjs";
import { gemini, settings } from "./settings.mjs";
import { load, log, save } from "./store.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR;
export const db = load("gry.json", { games: {}, alerts: [], tags: {}, tagsAt: 0, started: 0, lists: {} });
db.out ??= {};
/** Listę spoza Steama czytam raz na godzinę, a pomiędzy tym strona pokazuje ostatnią. */
Object.assign(outside, db.outside ?? {});
export const scan = { busy: false, step: "", at: db.at ?? 0, quickAt: 0, next: 0, error: "", checked: 0, seconds: 0 };
const list = () => Object.values(db.games);

/** Karta ze sklepu jest po polsku, ale nazwę trzymam oryginalną, bo pod nią grę widać na YouTube i TikToku. */
function merge(card, now, original = "") {
  const g = db.games[card.id] ??= { id: card.id, first: now, h: [], alerted: {} };
  if (original) g.en = original;
  return Object.assign(g, card, { name: g.en || card.name });
}

async function readLists(quick) {
  const lists = {}, released = [], now = Date.now();
  const take = async (key, options, pages) => {
    const found = [];
    for (let page = 0; page < pages; page++) { const part = await search(options, page * 100); found.push(...part); if (part.length < 90) break; }
    lists[key] = found;
  };
  if (quick) {
    await Promise.all([take("new", { filter: "popularnew" }, 1), take("released", { sort_by: "Released_DESC", category1: 998 }, 1)]);
    released.push(...lists.released);
  } else {
    await Promise.all([
      take("new", { filter: "popularnew" }, 1), take("top", { filter: "topsellers" }, 3), take("wish", { filter: "popularwishlist" }, 2), take("soon", { filter: "popularcomingsoon" }, 1),
      take("demos", { sort_by: "Released_DESC", category1: 10 }, 2),
      (async () => {
        for (let page = 0; page < 14; page++) {
          const part = await search({ sort_by: "Released_DESC", category1: 998 }, page * 100);
          released.push(...part);
          if (part.length < 90 || (part.at(-1).date && now - part.at(-1).date > 46 * DAY)) break;
        }
      })(),
    ]);
  }
  delete lists.released;
  return { lists, released };
}

/** Liczba graczy: często tam, gdzie coś się dzieje, rzadko tam, gdzie pusto. */
function wantsPlayers(g, now, quick) {
  if (g.soon || g.parent || g.rel > now) return false;
  const age = now - g.rel, last = g.pAt ?? 0;
  if (quick) return age < 3 * DAY || g.level > 0 || g.r24 >= 8;
  if (age < 4 * DAY || g.level > 0 || (g.players ?? 99) >= 40) return true;
  if (g.n < 5) return now - last > 24 * HOUR;
  return now - last > 5 * HOUR;
}
/** Recenzje czytam tylko tam, gdzie doszły nowe albo stare zaraz wypadną z 24 godzin. */
function wantsReviews(g, now) {
  if (g.soon || g.parent || g.n < 5 || g.rel > now) return false;
  if (now - g.rel > 60 * DAY && !g.top && !(g.level > 0)) return false;
  return g.n !== g.nAt || ((g.r24 ?? 0) > 0 && now - (g.rAt ?? 0) > 2 * HOUR);
}

const clean = text => text.replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/\s+/g, " ").trim();
const cut = (text, size) => text.length <= size ? text : `${text.slice(0, size).replace(/\s+\S*$/, "").replace(/[,;:–-]$/, "")}…`;
export const tagList = g => g.tags.filter(tag => ![560542, 597, 4182, 492].includes(tag)).map(tag => db.tags[tag]?.[0]).filter(Boolean);
/** Streszczenie: z Gemini, gdy jest klucz, inaczej opis ze sklepu. Gry bez polskiego opisu dostają na początku polskie tagi. */
export function summary(g) {
  if (g.ai) return `${g.ai.opis}${/[.!?…]$/.test(g.ai.opis) ? "" : "."}${g.ai.haczyk ? ` ${g.ai.haczyk}` : ""}`;
  if (g.pl) return clean(g.desc);
  const tags = tagList(g).slice(0, 4).join(", ").toLowerCase();
  return `${tags ? `${tags[0].toUpperCase()}${tags.slice(1)}. ` : ""}${clean(g.desc)}`;
}

/** Skrót wyniku z Robloksa do list i alertów. */
const short = rb => rb ? { status: rb.status, name: rival(rb)?.name ?? "", playing: rival(rb)?.playing ?? 0 } : null;
/** Powiadamiam tylko o okazjach: raz, gdy gra nią zostaje, i drugi raz, gdy mocno przyspieszy. */
async function raiseAlerts(now, quiet) {
  const due = list().filter(g => !g.parent && isChance(g, now)).filter(g => { const last = g.alerted.okazja; return !last || now - last.at > 45 * DAY || (g.level >= 2 && last.level < 2); }).sort((a, b) => b.mom - a.mom), again = new Set(due.filter(g => g.alerted.okazja).map(g => g.id));
  for (const g of due) g.alerted.okazja = { level: g.level, at: now };
  if (quiet || !due.length) return;
  const wanted = due.filter(g => settings.upcoming || !(g.soon || g.rel > now));
  for (const g of wanted.slice(0, 6)) if (!g.pl && !g.ai) g.ai = await describe(g, tagList(g).slice(0, 8), gemini) ?? undefined;
  db.alerts = [...wanted.map(g => ({ id: `${g.id}-${now}`, game: g.id, name: g.name, img: g.img, at: now, level: g.level, before: Boolean(g.soon || g.rel > now), why: proof(g, now), text: summary(g), fit: g.fit, rb: short(g.rb) })), ...db.alerts].slice(0, 300);
  for (const g of wanted.slice(0, 4)) notify({ title: `${again.has(g.id) ? "Przyspiesza" : "Okazja na Roblox"}: ${g.name}`, body: cut(`${shout(g.rb)} ${proof(g, now).join(", ").replace(/^./, c => c.toUpperCase())}. ${summary(g)}`, 340), game: g.id, url: `https://store.steampowered.com/app/${g.id}/`, level: 2 });
  const rest = wanted.slice(4);
  if (rest.length) notify({ title: `Jeszcze ${rest.length} ${plural(rest.length, "okazja", "okazje", "okazji")} na Roblox`, body: cut(rest.map(g => g.name).join(", "), 300), game: 0, url: "", level: 1 });
  log("Okazje:", wanted.map(g => g.name).join(", "));
}
/** Dowód, że gra jest na topie. Gdy żaden próg alertu nie zadziałał, podaję same liczby. */
function proof(g, now) {
  const before = g.soon || g.rel > now, facts = g.why?.length ? g.why.slice(0, 2) : [before ? g.demoPlayers ? `${g.demoPlayers} osób w demo` : "" : `${g.players} osób gra teraz`];
  return [...facts, before ? `premiera ${new Date(g.rel).toLocaleDateString("pl-PL", { day: "numeric", month: "long", timeZone: "Europe/Warsaw" })}` : since(g.rel, now), !before && g.n >= 10 ? `${g.pos}% na plus` : ""].filter(Boolean);
}

/** Gry z itch.io i IncrementalDB. Alert idzie dopiero po porównaniu z Robloksem. */
function tellOutside(now) {
  for (const item of outside.list) {
    const own = db.out[item.key];
    if (!own || own.told || item.steam || outside.list.some(other => other !== item && other.name.toLowerCase() === item.name.toLowerCase() && db.out[other.key]?.told) || !worth(item, own, now) || !own.rb || own.rb.status === "zajete") continue;
    own.told = true;
    const why = [`${item.rank}. miejsce wśród popularnych na ${item.from}`];
    db.alerts.unshift({ id: `${item.key}-${now}`, game: 0, url: item.url, name: item.name, img: item.img, at: now, level: 1, out: item.from, why, text: cut(clean(item.desc), 260), fit: own.fit, rb: short(own.rb) });
    if (settings.outside) notify({ title: `Okazja spoza Steama: ${item.name}`, body: cut(`${shout(own.rb)} ${why[0]}. ${clean(item.desc)}`, 330), game: 0, url: item.url, level: 1 });
  }
}
async function checkOutside(now) {
  const first = !Object.keys(db.out).length;
  await readOutside();
  db.outside = { ...outside };
  for (const item of outside.list) {
    const seen = db.out[item.key];
    db.out[item.key] = { ...seen, at: now, first: seen?.first ?? now, told: seen?.told ?? first };
  }
  for (const [key, value] of Object.entries(db.out)) if (now - value.at > 60 * DAY) delete db.out[key];
}

export async function run(quick = false) {
  if (scan.busy) return false;
  const begun = Date.now(), now = begun, start = !db.started;
  Object.assign(scan, { busy: true, step: "Czytam listy Steama", error: "" });
  net.failed = 0;
  try {
    if (now - db.tagsAt > 7 * DAY) { db.tags = await tagNames().catch(() => db.tags); db.tagsAt = now; }
    const { lists, released } = await readLists(quick);
    const ids = new Set();
    for (const part of [...Object.values(lists), released]) for (const item of part) ids.add(item.id);
    for (const g of list()) if (quick ? g.level > 0 || g.r24 >= 8 || now - g.rel < 3 * DAY : g.level > 0 || (g.players ?? 0) >= 40) ids.add(g.id);
    if (quick) for (const g of list()) if (!(g.level > 0 || g.r24 >= 8 || now - g.rel < 3 * DAY)) ids.delete(g.id);

    scan.step = "Czytam karty gier";
    const names = new Map([...Object.values(lists), released].flat().map(item => [item.id, item.name])), found = await cards([...ids]);
    for (const card of found.values()) merge(card, now, names.get(card.id));
    for (const [key, field] of [["new", "hit"], ["top", "top"], ["wish", "wish"]]) if (lists[key]?.length) for (const g of list()) delete g[field];
    for (const [key, field] of [["new", "hit"], ["top", "top"], ["wish", "wish"]]) lists[key]?.forEach((item, index) => { if (db.games[item.id]) db.games[item.id][field] = index + 1; });
    if (lists.wish) for (const g of list()) if (g.wish) {        // miejsce na listach życzeń raz dziennie, do porównania z zeszłym tygodniem
      g.w = (g.w ?? []).filter(([time]) => now - time < 9 * DAY);
      if (!g.w.length || now - g.w.at(-1)[0] > 20 * HOUR) g.w.push([now, g.wish]);
      const week = g.w.find(([time]) => now - time > 2 * DAY);
      g.wishBefore = week?.[1];
    }

    const mute = list().filter(g => !g.parent && g.ed === undefined).map(g => g.id);
    if (mute.length) for (const [id, text] of await english(mute)) db.games[id].ed = text;
    learn(list().filter(g => !g.parent));
    for (const g of list()) if (!g.parent) Object.assign(g, fit(g, db.tags));

    scan.step = "Liczę graczy";
    const count = list().filter(g => ids.has(g.id) && wantsPlayers(g, now, quick));
    await each(count, 6, async g => { g.players = await players(g.id); g.pAt = now; });
    const demos = quick ? [] : list().filter(g => !g.parent && (g.soon || g.rel > now) && g.demo);
    const loose = quick ? [] : list().filter(g => g.parent && ids.has(g.id) && !db.games[g.parent]);
    if (loose.length) for (const card of (await cards([...new Set(loose.map(g => g.parent))])).values()) { const g = merge(card, now); if (g.demo && (g.soon || g.rel > now)) demos.push(g); }
    await each(demos.filter(g => (g.demoPlayers ?? 99) >= 10 || now - (g.dAt ?? 0) > 5 * HOUR), 6, async g => { g.demoPlayers = await players(g.demo); g.dAt = now; });

    scan.step = "Liczę nowe recenzje";
    await each(list().filter(g => !g.parent && g.demo && (g.soon || g.rel > now) && g.demoPlayers >= 30 && now - (g.d24At ?? 0) > 50 * 60_000), 5, async g => { g.demo24 = (await fresh(g.demo, now)).r24; g.d24At = now; });
    await each(list().filter(g => ids.has(g.id) && wantsReviews(g, now)), 5, async g => { Object.assign(g, await fresh(g.id, now), { nAt: g.n, rAt: now }); });
    await each(list().filter(g => !g.soon && (g.r24 ?? 0) >= 8 && now - (g.dayAt ?? 0) > 6 * HOUR), 4, async g => { g.daily = await daily(g.id); g.dayAt = now; g.usual = usual(g.daily, now); });

    scan.step = "Oceniam, co się wybija";
    for (const g of list()) {
      if (g.parent) continue;
      const verdict = judge(g, now);
      Object.assign(g, { level: verdict.level, why: verdict.why, grow: verdict.grow, mom: Math.round(momentum(g, now) * 10) / 10 });
      if (verdict.level) g.hotAt ??= now; else delete g.hotAt;
      const shown = g.soon || g.rel > now ? g.demoPlayers : g.players;
      if (shown >= 5 && (g.pAt === now || g.dAt === now)) { g.h.push([now, shown, g.n]); g.peak = Math.max(g.peak ?? 0, shown); }
    }
    if (!quick) { scan.step = "Zaglądam poza Steam"; await checkOutside(now).catch(error => log("Poza Steamem", error)); tidy(now); }
    await scout(list(), outside.list, db.out, now, quick);
    if (charts.rising.length) db.rising = charts.rising;
    await raiseAlerts(now, start || !db.rules2);      // po zmianie zasad obecne okazje są tylko na liście
    db.rules2 = true;
    tellOutside(now);
    db.started ||= now;
    db.quickAt = now;
    if (!quick) db.at = scan.at = now;
    scan.quickAt = now;
    scan.checked = ids.size;
    if (net.failed > 40) scan.error = "Steam nie odpowiedział na część pytań. Następne sprawdzenie to uzupełni.";
    save("gry.json", db);
    return true;
  } catch (error) {
    scan.error = `Nie udało się sprawdzić Steama: ${error.message}`;
    log("Sprawdzanie", error);
    return false;
  } finally {
    scan.seconds = Math.round((Date.now() - begun) / 1000);
    Object.assign(scan, { busy: false, step: "" });
    log(quick ? "Szybkie sprawdzenie" : "Pełne sprawdzenie", `${scan.checked} gier, ${scan.seconds} s, błędy: ${net.failed}`);
  }
}

/** Co godzinę przez 8 dni, potem najwyższy wynik dnia. Gry bez ruchu i spoza okna usuwam. */
function tidy(now) {
  for (const g of list()) {
    const recent = g.h.filter(([time]) => now - time < 8 * DAY), older = g.h.filter(([time]) => now - time >= 8 * DAY), best = new Map();
    for (const point of older) { const day = Math.floor(point[0] / DAY); if (!best.has(day) || best.get(day)[1] < point[1]) best.set(day, point); }
    g.h = [...[...best.values()].slice(-120), ...thin(recent, now)];
    const idle = !g.level && !g.top && !g.wish && !(g.players >= 40), age = now - Math.max(g.rel || 0, g.first);
    if (idle && age > 75 * DAY && !g.alerted.gra && !g.alerted.przed) delete db.games[g.id];
  }
}
/** Pomiary co 15 minut zostają z ostatniej doby, starsze przerzedzam do godzinnych. */
function thin(points, now) {
  let last = 0;
  return points.filter(([time]) => { if (now - time < DAY || time - last >= 50 * 60_000) { last = time; return true; } return false; });
}

/* ---------- to, co dostaje strona ---------- */

const brief = g => ({
  id: g.id, name: g.name, img: g.img, level: g.level, why: g.why, text: summary(g), tags: tagList(g).slice(0, 5), rel: g.rel, soon: Boolean(g.soon || g.rel > Date.now()), exact: g.exact !== false, players: g.players ?? null, was: null,
  grow: g.grow ?? null, n: g.n, pos: g.pos, r3: g.r3 ?? 0, r24: g.r24 ?? 0, usual: g.usual ?? null, demo: g.demoPlayers ?? null, demoId: g.demo || 0, wish: g.wish ?? null, top: g.top ?? null, price: g.price, off: g.off, mom: g.mom, hotAt: g.hotAt ?? 0, fit: g.fit ?? 0, good: g.good ?? [], bad: g.bad ?? [], rb: short(g.rb), demo24: g.demo24 ?? 0,
});
export function overview() {
  const now = Date.now(), all = list().filter(g => !g.parent), out = g => g.soon || g.rel > now, recent = g => out(g) ? g.exact && g.rel : now - g.rel < 30 * DAY;
  const score = g => (g.fit / 100) ** 2 * Math.sqrt((g.mom ?? 0) + 15) * (g.rb.status === "wolne" ? 1.2 : 1), chances = all.filter(g => isChance(g, now)).sort((a, b) => score(b) - score(a)).slice(0, 20);
  // Motywy liczę z gier, które teraz idą w górę. Obrazki pokazuję tylko tych, których nikt jeszcze dobrze nie zrobił na Robloksie.
  const pool = all.filter(g => !out(g) && now - g.rel < 60 * DAY), rising = all.filter(g => recent(g) && g.fit >= 50 && (g.level || g.players >= 300 || g.r24 >= 15 || g.demoPlayers >= 100)), open = new Map(rising.filter(g => g.rb?.status !== "zajete").map(g => [g.id, [g.name, g.img]]));
  return {
    chances: chances.map(brief), now, scan: { ...scan }, started: db.started, watched: all.filter(g => g.fit >= 60 && recent(g)).length,
    themes: themes(rising, pool, db.tags).map(theme => ({ ...theme, games: theme.games.filter(id => open.has(id)) })), pool: pool.length, names: Object.fromEntries([...open, ...chances.map(g => [g.id, [g.name, g.img]])]), rising: db.rising ?? [],
    outside: outside.list.filter(item => !item.steam && worth(item, db.out[item.key], now) && db.out[item.key].rb && db.out[item.key].rb.status !== "zajete").filter((item, index, all) => all.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) === index).slice(0, 6).map(item => ({ ...item, rb: short(db.out[item.key].rb) })),
    alerts: db.alerts.filter(item => !item.start).slice(0, 60),
  };
}
export async function details(id) {
  const g = db.games[id];
  if (!g) return null;
  if (!g.soon && g.n >= 1 && Date.now() - (g.dayAt ?? 0) > 3 * HOUR) { try { g.daily = await daily(id); g.dayAt = Date.now(); g.usual = usual(g.daily, Date.now()); } catch (error) { log("Wykres", error); } }
  return { ...brief(g), by: g.by, desc: clean(g.desc), pl: g.pl, ai: g.ai ?? null, roblox: g.rb ? { at: g.rb.at, peak: g.rb.peak, status: g.rb.status, list: g.rb.list, q: g.rb.q } : null, allTags: tagList(g), peak: g.peak ?? null, h: g.h.map(([time, count]) => [time, count]), daily: g.daily ?? [], alerts: db.alerts.filter(item => item.game === id).slice(0, 10) };
}
export const starters = () => list().filter(g => !g.parent && isChance(g)).sort((a, b) => b.mom - a.mom).slice(0, 5);
