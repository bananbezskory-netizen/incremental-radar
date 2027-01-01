/** Sprawdzanie Steama: pełne co godzinę, szybkie (nowości i gry już w ruchu) pomiędzy nimi. */
import { describe } from "./ai.mjs";
import { outside, readOutside } from "./outside.mjs";
import { notify } from "./push.mjs";
import { scout, shout } from "./market.mjs";
import { charts, fit, learn, rival } from "./roblox.mjs";
import { LEVELS, judge, momentum, plural, since, themes, usual } from "./rules.mjs";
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
const short = rb => rb ? { status: rb.status, copies: rb.copies, name: rival(rb)?.name ?? "", playing: rival(rb)?.playing ?? 0 } : null;
const TITLES = ["", "Wczesny sygnał", "Wybija się", "Eksplozja"];
async function raiseAlerts(now, quiet) {
  const due = [];
  for (const g of list()) {
    if (!g.level || g.parent) continue;
    const key = g.soon || g.rel > now ? "przed" : "gra", before = g.alerted[key] ?? { level: 0, at: 0 }, old = now - before.at > 45 * DAY;
    if (g.level <= before.level && !old) continue;
    g.alerted[key] = { level: g.level, at: now };
    due.push(g);
  }
  due.sort((a, b) => b.level - a.level || b.mom - a.mom);
  const free = g => g.fit >= 75 && ["wolne", "start"].includes(g.rb?.status);
  const wanted = quiet ? [] : due.filter(g => (!settings.roblox_only || g.fit >= 55) && (!settings.only_strong || g.level >= 2 || free(g)) && (settings.upcoming || !(g.soon || g.rel > now)));
  wanted.sort((a, b) => free(b) - free(a));
  for (const g of wanted.slice(0, 6)) if (!g.pl && !g.ai) g.ai = await describe(g, tagList(g).slice(0, 8), gemini) ?? undefined;
  const made = due.map(g => ({ id: `${g.id}-${now}`, game: g.id, name: g.name, img: g.img, at: now, level: g.level, before: Boolean(g.soon || g.rel > now), why: g.why, text: summary(g), players: g.players ?? null, n: g.n, fit: g.fit, rb: short(g.rb), start: quiet || undefined }));
  db.alerts = [...made, ...db.alerts].slice(0, 400);
  if (quiet) return;
  for (const g of wanted.slice(0, 4)) {
    const before = g.soon || g.rel > now, facts = [...g.why.slice(0, 2), ...(before ? [] : [g.n >= 10 ? `${g.pos}% na plus` : "", since(g.rel, now)].filter(Boolean))].join(", ");
    notify({ title: `${free(g) ? "Okazja na Roblox" : before ? "Przed premierą" : TITLES[g.level]}: ${g.name}`, body: cut(`${g.fit >= 55 ? `${shout(g.rb)} ` : ""}${facts[0].toUpperCase()}${facts.slice(1)}. ${summary(g)}`, 340), game: g.id, url: `https://store.steampowered.com/app/${g.id}/`, level: g.level });
  }
  const rest = wanted.slice(4);
  if (rest.length) notify({ title: `Jeszcze ${rest.length} ${plural(rest.length, "gra się wybija", "gry się wybijają", "gier się wybija")}`, body: cut(rest.map(g => g.name).join(", "), 300), game: 0, url: "", level: 1 });
  if (wanted.length) log("Alerty:", wanted.map(g => `${g.name} (${LEVELS[g.level]})`).join(", "));
}

async function checkOutside(now) {
  const first = !Object.keys(db.out).length;
  await readOutside();
  db.outside = { ...outside };
  for (const item of outside.list) {
    const seen = db.out[item.key];
    db.out[item.key] = { at: now, first: seen?.first ?? now, told: seen?.told ?? first };
    if (item.steam || db.out[item.key].told || item.rank > 10) continue;
    db.out[item.key].told = true;
    const own = db.out[item.key];
    Object.assign(own, fit({ name: item.name, desc: item.desc }, db.tags));
    db.alerts.unshift({ fit: own.fit, id: `${item.key}-${now}`, game: 0, url: item.url, name: item.name, img: item.img, at: now, level: 1, out: item.from, why: [`${item.rank}. miejsce wśród popularnych na ${item.from}`], text: cut(clean(item.desc), 260) });
    if (settings.outside && (!settings.roblox_only || own.fit >= 44)) notify({ title: `Poza Steamem: ${item.name}`, body: cut(`${item.rank}. miejsce wśród popularnych na ${item.from}. ${clean(item.desc)}`, 330), game: 0, url: item.url, level: 1 });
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
    await raiseAlerts(now, start);
    db.started ||= now;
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

/** Gra, na którą warto teraz patrzeć pod kątem Robloksa. */
export const lively = (g, now) => g.soon || g.rel > now ? g.level > 0 || g.demoPlayers >= 40 || g.wish <= 40 : g.level > 0 || (now - g.rel < 50 * DAY && (g.players >= 150 || g.r24 >= 12));

/* ---------- to, co dostaje strona ---------- */

const brief = g => ({
  id: g.id, name: g.name, img: g.img, level: g.level, why: g.why, text: summary(g), tags: tagList(g).slice(0, 5), rel: g.rel, soon: Boolean(g.soon || g.rel > Date.now()), players: g.players ?? null, was: null,
  grow: g.grow ?? null, n: g.n, pos: g.pos, r3: g.r3 ?? 0, r24: g.r24 ?? 0, usual: g.usual ?? null, demo: g.demoPlayers ?? null, demoId: g.demo || 0, wish: g.wish ?? null, top: g.top ?? null, price: g.price, off: g.off, mom: g.mom, hotAt: g.hotAt ?? 0, fit: g.fit ?? 0, good: g.good ?? [], bad: g.bad ?? [], rb: short(g.rb), demo24: g.demo24 ?? 0,
});
export function overview() {
  const now = Date.now(), all = list().filter(g => !g.parent), out = g => g.soon || g.rel > now;
  const hot = all.filter(g => g.level && !out(g)).sort((a, b) => b.mom - a.mom), upcoming = all.filter(g => out(g) && (g.level || g.wish <= 30 || g.demoPlayers >= 100)).sort((a, b) => b.level - a.level || b.mom - a.mom);
  const base = all.filter(g => !out(g) && now - g.rel < 60 * DAY), strong = base.filter(g => g.level || g.players >= 300 || g.r24 >= 20), ids = new Set(hot.map(g => g.id));
  // Okazje: gry, które pasują na Roblox i dopiero nabierają rozpędu na Steamie. Na górze te, których nikt jeszcze dobrze nie zrobił.
  const order = { wolne: 0, start: 0, uwaga: 1, zajete: 2 }, chance = g => (g.fit / 100) ** 2 * Math.sqrt((g.mom ?? 0) + 15) * (g.rb.status === "wolne" ? 1.15 : 1);
  const chances = all.filter(g => g.fit >= 55 && g.rb && lively(g, now)).sort((a, b) => order[a.rb.status] - order[b.rb.status] || chance(b) - chance(a)).slice(0, 60);
  return {
    chances: chances.map(brief), rising: db.rising ?? [], now, scan: { ...scan }, started: db.started, hot: hot.slice(0, 60).map(brief), upcoming: upcoming.slice(0, 40).map(brief),
    steady: all.filter(g => !out(g) && !ids.has(g.id) && g.players >= 300 && now - g.rel < 120 * DAY).sort((a, b) => b.players - a.players).slice(0, 25).map(brief),
    themes: themes([...strong, ...upcoming.filter(g => g.level)], base, db.tags), pool: base.length,
    outside: outside.list.filter(item => !item.steam).slice(0, 26).map(item => ({ ...item, fit: db.out[item.key]?.fit ?? null, rb: short(db.out[item.key]?.rb) })), outsideNote: outside.itch ? "itch.io nie wpuszcza serwerów, więc tych gier tu nie ma." : "",
    alerts: db.alerts.slice(0, 80), names: Object.fromEntries(strong.concat(upcoming, chances).map(g => [g.id, [g.name, g.img]])),
  };
}
export async function details(id) {
  const g = db.games[id];
  if (!g) return null;
  if (!g.soon && g.n >= 1 && Date.now() - (g.dayAt ?? 0) > 3 * HOUR) { try { g.daily = await daily(id); g.dayAt = Date.now(); g.usual = usual(g.daily, Date.now()); } catch (error) { log("Wykres", error); } }
  return { ...brief(g), by: g.by, desc: clean(g.desc), pl: g.pl, ai: g.ai ?? null, roblox: g.rb ? { at: g.rb.at, status: g.rb.status, list: g.rb.list, copies: g.rb.copies, q: g.rb.q } : null, allTags: tagList(g), peak: g.peak ?? null, h: g.h.map(([time, count]) => [time, count]), daily: g.daily ?? [], alerts: db.alerts.filter(item => item.game === id).slice(0, 10) };
}
export const starters = () => list().filter(g => g.level && !g.parent && !(g.soon || g.rel > Date.now())).sort((a, b) => b.mom - a.mom).slice(0, 5);
