/** Roblox: czy gra pasuje na tę platformę i czy ktoś już zrobił podobną. Korzysta z publicznej wyszukiwarki i danych gier, bez konta. */
import { randomUUID } from "node:crypto";
import { each } from "./steam.mjs";

const SEARCH = process.env.IR_RB_SEARCH || "https://apis.roblox.com", GAMES = process.env.IR_RB_GAMES || "https://games.roblox.com", PICTURES = process.env.IR_RB_PICTURES || "https://thumbnails.roblox.com";
const DAY = 86400_000, session = randomUUID();

/* ---------- zapytania ---------- */

/** Roblox ogranicza liczbę pytań na minutę. Mam na to osobny, krótki limit czasu, żeby nigdy nie wstrzymać alertów ze Steama. Reszta poczeka na następne sprawdzenie. */
const limit = { until: 0, next: {}, refused: 0, asked: 0, why: {} };
export const start = ms => Object.assign(limit, { until: Date.now() + ms, next: {}, refused: 0, asked: 0, why: {}, note: "" });
export const report = () => `${limit.asked} zapytań${Object.keys(limit.why).length ? `, odmowy: ${Object.entries(limit.why).map(([name, count]) => `${name} x${count}`).join(", ")} (${limit.note})` : ""}`;
export const over = () => Date.now() > limit.until || limit.refused >= 40;
const GAP = { search: Number(process.env.IR_RB_GAP || 350), games: 250, pictures: 250, charts: 600 };
async function ask(kind, url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (over()) throw new Error("koniec czasu na Roblox");
    const turn = Math.max(Date.now(), limit.next[kind] ?? 0);
    limit.next[kind] = turn + GAP[kind];
    if (turn > Date.now()) await new Promise(resolve => setTimeout(resolve, turn - Date.now()));
    limit.asked++;
    let status = "brak odpowiedzi", wait = 2;
    try {
      const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (incremental-radar)" }, signal: AbortSignal.timeout(12_000) });
      // Serwerom Roblox pozwala na jedno wyszukiwanie co kilka sekund, domowym łączom na kilka na sekundę. Tempo biorę z odpowiedzi.
      if (kind === "search" && /^1,/.test(response.headers.get("x-ratelimit-limit") ?? "")) GAP.search = 5200;
      if (response.ok) { limit.refused = 0; return await response.json(); }
      status = `${kind} ${response.status}`;
      wait = Number(response.headers.get("retry-after") || response.headers.get("x-ratelimit-reset")) || 5;
      limit.note ||= `${status}: limit ${response.headers.get("x-ratelimit-limit")}, reset ${response.headers.get("x-ratelimit-reset")}, retry ${response.headers.get("retry-after")}, ${(await response.text()).slice(0, 120)}`;
      if (response.status < 429) { limit.why[status] = (limit.why[status] ?? 0) + 1; limit.refused++; throw new Error(status); }
    } catch (error) { if (error.message === status) throw error; status = `${kind} ${error.name}`; }
    limit.why[status] = (limit.why[status] ?? 0) + 1;
    limit.refused++;
    limit.next[kind] = Math.max(limit.next[kind], Date.now() + Math.min(20, wait) * 1000);
  }
  throw new Error(`${kind}: odmowa`);
}

/* ---------- czy pasuje ---------- */

/** Wagi dobrane tak, żeby gry, które mają już na Robloksie udane odpowiedniki, wychodziły na górę. */
const TAGS = {
  "First-Person": [10, "widok z pierwszej osoby"], "3D": [7, "grafika 3D"], "Third Person": [7, "widok zza postaci"], "Online Co-Op": [7, "gra ze znajomymi"], "Co-op": [7, "gra ze znajomymi"], Multiplayer: [5, "gra ze znajomymi"], Physics: [6, "zabawa fizyką"], "Job Simulator": [8, "prosta praca w kółko"],
  Cleaning: [8, "sprzątanie"], Mining: [6, "kopanie"], Collectathon: [5, "zbieranie"], "Farming Sim": [6, "farma"], Farming: [5, "farma"], Building: [5, "budowanie"], Destruction: [8, "niszczenie"], Zombies: [6, "zombie"], Funny: [4, "humor"], Exploration: [3, ""], Sandbox: [4, ""], "Family Friendly": [4, "dla każdego wieku"],
  "Creature Collector": [8, "zbieranie stworków"], Fishing: [7, "łowienie"], "Tower Defense": [6, "obrona bazy"], Animals: [3, ""], Driving: [4, "jazda"], "Shop Keeper": [5, "własny sklep"], Parkour: [5, "parkour"], "Open World": [4, ""],
  "Desktop Companion": [-40, "działa na pulpicie komputera"], "2D": [-14, "grafika 2D"], "Pixel Graphics": [-7, "pikselowa grafika"], "Top-Down": [-5, "widok z góry"], "Auto Battler": [-7, "walka toczy się sama"], "Card Game": [-12, "karty"], Deckbuilding: [-12, "karty"], "Card Battler": [-12, "karty"], "Text-Based": [-25, "głównie tekst"], "Visual Novel": [-22, "głównie tekst"], Minimalist: [-6, ""],
  "Point & Click": [-9, "samo klikanie"], "Turn-Based": [-7, "tury"], "Turn-Based Combat": [-7, "tury"], "Strategy RPG": [-6, ""], MMORPG: [-10, "za duża do odtworzenia"], "Massively Multiplayer": [-5, ""], Idler: [-4, ""], Gambling: [-20, "hazard, zakazany na Robloksie"], "Sexual Content": [-80, "treści dla dorosłych"], Nudity: [-80, "treści dla dorosłych"], Hentai: [-90, "treści dla dorosłych"], NSFW: [-90, "treści dla dorosłych"],
  Mature: [-15, "treści dla dorosłych"], Gore: [-8, "dużo krwi"], Violent: [-4, ""], "Psychological Horror": [-7, ""], Politics: [-10, "polityka"], Political: [-10, "polityka"], "Story Rich": [-4, ""], Programming: [-15, "programowanie"], Typing: [-10, ""], Solitaire: [-15, "karty"],
};
const IDEAS = [
  ["absurdalnie wielka liczba", /\b(million|billion|trillion|quadrillion|quintillion)s?\b|\b\d{1,3}(?:[ ,.]\d{3}){2,}\b/], ["planeta, ocean, kosmos", /\b(planets?|earth|moon|sun|asteroids?|ocean)\b/], ["hordy, zombie, szkielety", /\b(skeletons?|zombies?|hordes?|undead|swarms?|mosquito\w*)\b/], ["kopanie", /\b(dig|digging|dug|hole|mine|mining|shovel)\b/], ["sprzątanie", /\b(clean\w*|tidy\w*|scrub\w*|vacuum\w*|wash\w*|sweep\w*|trash|junk)\b/],
  ["niszczenie", /\b(smash\w*|shred\w*|crush\w*|destroy\w*|demolish\w*|peel\w*|crack\w*)\b/], ["jedzenie", /\b(eat\w*|devour\w*|swallow\w*|hungry|drink\w*)\b/], ["zbieranie plonów", /\b(harvest\w*|farm\w*|crops?|grass|pick\w*)\b/], ["budowanie", /\b(build\w*|tycoon)\b/],
];
const BANNED = /\b(shit\w*|fuck\w*|sex\w*|drugs?|cocaine|weed|alcohol|beer|wine|vodka|casino|gambl\w*|slot machines?|boob\w*|erotic|suicid\w*)\b/;

/** 0–100 i powody. Bez tagów (gry spoza Steama) liczy się sam temat. */
export function fit(g, names) {
  const text = `${g.name} ${g.ed || g.desc || ""}`.toLowerCase(), good = [], bad = [];
  let sum = 0;
  const note = (points, name) => { sum += points; if (name) (points > 0 ? good : bad).push([Math.abs(points), name]); };
  const ideas = IDEAS.filter(([, pattern]) => pattern.test(text));
  ideas.forEach(([name], index) => note(index < 3 ? 7 : 0, name));
  for (const tag of g.tags ?? []) { const found = TAGS[names[tag]?.[1]]; if (found) note(...found); }
  if (BANNED.test(text)) note(-35, "słowa lub tematy, których Roblox zabrania");
  const pick = list => [...new Map(list.sort((a, b) => b[0] - a[0]).map(([, name]) => [name, 1])).keys()].slice(0, 4);
  const raw = (g.tags ?? []).length ? 100 / (1 + Math.exp(-(sum - 8) / 16)) : Math.min(78, 30 + sum * 2), score = BANNED.test(text) ? Math.min(40, raw) : raw;
  return { fit: Math.max(0, Math.round(score)), good: pick(good), bad: pick(bad).slice(0, 2) };
}

/* ---------- czego szukać ---------- */

const STOP = new Set("a an the of and or to in on for with your you is are it its this that from by as at be into up out all will can one no not more my me we our i s t re ll ve u game games demo incremental idle idler clicker simulator sim simulation about how they their them most than then so just get make made play player players new free online co op coop first person short cozy relaxing small big huge upgrades upgrade unlock build start tiny until every each through over while have has who what where when which there here only own even ever never alone friends friend solo down click progression progress numbers number grow earn money collect endless active world experience adventure before throughout entire comes come put size bigger feel freely going".split(" "));
const HUGE = /^(million|billion|trillion|quadrillion|quintillion|hundred|thousand|infinite)s?$|^\d{3,}$/;
const PLAIN = new Set(["simulator", "tycoon", "incremental", "clicker", "game", "obby", "rng", "upd", "update", "new", "roleplay", "event", "beta", "alpha", "anomaly", "the"]);
const stem = word => { for (const end of ["ations", "ation", "ingly", "ings", "ing", "ies", "ers", "er", "es", "ed", "s"]) if (word.endsWith(end) && word.length - end.length >= 3) return word.slice(0, -end.length) + (end === "ies" ? "y" : ""); return word; };
const words = text => text.toLowerCase().replace(/['’]s?\b/g, "").replace(/(\d)[,.](?=\d{3})/g, "$1").match(/[a-z]+|\d+/g) ?? [];
const useful = text => words(text).filter(word => word.length > 2 && !STOP.has(word) && !HUGE.test(word) && !/^\d/.test(word));

let rare = null;       // jak często słowo pada w opisach wszystkich incrementali
export function learn(games) {
  const seen = new Map();
  for (const g of games) for (const word of new Set(useful(`${g.name} ${g.ed || ""}`).map(stem))) seen.set(word, (seen.get(word) ?? 0) + 1);
  rare = { seen, all: Math.max(50, games.length) };
}
/** Najważniejsze słowa pomysłu: te z nazwy liczą się potrójnie, a słowa częste w każdej grze prawie wcale. */
export function essence(name, text = "") {
  const title = useful(name), score = new Map();
  const add = (word, weight) => { const key = stem(word), old = score.get(key) ?? [0, word]; score.set(key, [old[0] + weight, old[1]]); };
  title.forEach(word => add(word, 3));
  useful(text).forEach(word => add(word, 1));
  const weight = key => { const n = rare?.seen.get(key) ?? 0; return n > 1 ? Math.log(rare.all / (1 + n)) : 3; };
  const top = [...score].map(([key, [times, word]]) => ({ key, word, w: times * weight(key) })).sort((a, b) => b.w - a.w).slice(0, 6), own = new Set(title.map(stem));
  // Nazwa wymyślona (np. „SCRAPSCRAP”) nic nie mówi o grze, wtedy liczą się słowa z opisu.
  const told = new Set(useful(text).map(stem)), real = key => !text || told.has(key) || (rare?.seen.get(key) ?? 0) > 1;
  const core = top.slice(0, 4).filter(item => own.has(item.key) && real(item.key)), rest = top.filter(item => !own.has(item.key));
  return { top: core.length ? top : [...rest, ...top.filter(item => own.has(item.key))], core: core.length ? core.slice(0, 3) : rest.slice(0, 2), title: [...own], huge: words(name).some(word => HUGE.test(word)) };
}
function phrases(name, idea) {
  const title = name.replace(/\bdemo\b/gi, "").replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim(), [one, two] = idea.top;
  return [...new Set([title, one && two ? `${one.word} ${two.word}` : "", one ? `${one.word} ${idea.huge ? "million" : "simulator"}` : ""].filter(Boolean).map(text => text.toLowerCase().slice(0, 50)))];
}

/** 2: ten sam pomysł, 1: podobny, 0: coś innego. */
export function alike(idea, name, text = "") {
  const plain = name.replace(/\[[^\]]*\]|\([^)]*\)/g, " "), all = words(plain), own = new Set(all.filter(word => word.length > 2 && !STOP.has(word) && !HUGE.test(word)).map(stem).filter(word => !PLAIN.has(word))), huge = all.some(word => HUGE.test(word)), told = new Set(useful(text.slice(0, 700)).map(stem));
  const total = idea.core.reduce((sum, item) => sum + item.w, 0) || 1, hit = idea.core.filter(item => own.has(item.key)), extra = [...own].filter(word => !idea.top.some(item => item.key === word)).length, more = idea.top.filter(item => !hit.includes(item) && (own.has(item.key) || told.has(item.key))).length;
  if (idea.title.length && idea.title.every(key => own.has(key)) && extra + more <= 6 && own.size - idea.title.length <= 1 && (!idea.huge || huge || idea.title.length > 1)) return 2;
  if (!hit.length) return 0;
  const cover = hit.reduce((sum, item) => sum + item.w, 0) / total;
  if (idea.core.length > 1) return cover > 0.99 && extra <= 2 ? 2 : cover + more * 0.2 >= 0.75 ? 1 : 0;
  // Pomysł opisany jednym słowem (np. „crack”) musi mieć jeszcze drugie potwierdzenie.
  if (idea.huge ? huge && extra <= 2 : extra === 0 || (more >= 2 && extra <= 2)) return 2;
  return more >= 1 && extra <= 3 ? 1 : 0;
}

/* ---------- co już jest na Robloksie ---------- */

async function search(text) {
  const answer = await ask("search", `${SEARCH}/search-api/omni-search?searchQuery=${encodeURIComponent(text)}&pageToken=&sessionId=${session}&pageType=all`);
  return (answer?.searchResults ?? []).filter(group => group.contentGroupType === "Game").flatMap(group => group.contents ?? []).filter(item => item.universeId && !item.isSponsored);
}
async function facts(ids) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += 50) for (const item of (await ask("games", `${GAMES}/v1/games?universeIds=${ids.slice(i, i + 50).join(",")}`))?.data ?? []) found.set(item.id, item);
  return found;
}
export async function icons(list) {
  const need = list.filter(item => !item.img);
  for (let i = 0; i < need.length; i += 50) {
    const answer = await ask("pictures", `${PICTURES}/v1/games/icons?universeIds=${need.slice(i, i + 50).map(item => item.id).join(",")}&size=150x150&format=Webp&isCircular=false`).catch(() => null);
    for (const picture of answer?.data ?? []) for (const item of need) if (item.id === picture.targetId && picture.imageUrl) item.img = picture.imageUrl;
  }
}
/** Listy przebojów Robloksa. Łapią udane kopie, nawet gdy wyszukiwarka nie odpowie, i pokazują, co tam teraz rośnie. */
export const charts = { list: [], rising: [], at: 0 };
export async function readCharts() {
  const answer = await ask("charts", `${SEARCH}/explore-api/v1/get-sorts?sessionId=${session}&device=all&country=all`), all = new Map();
  for (const sort of answer.sorts ?? []) for (const item of sort.games ?? []) if (item.universeId && !item.isSponsored) all.set(item.universeId, { ...item, description: item.description ?? "" });
  if (all.size < 50) throw new Error("puste listy");
  Object.assign(charts, { list: [...all.values()], rising: (answer.sorts.find(sort => sort.sortId === "up-and-coming")?.games ?? []).filter(item => !item.isSponsored).slice(0, 20).map(item => ({ id: item.universeId, place: item.rootPlaceId, name: item.name.trim(), playing: item.playerCount ?? 0 })), at: Date.now() });
  await icons(charts.rising);
}
/** Podobna gra z większą liczbą graczy oznacza, że pomysł jest zajęty. Liczy się najwyższy wynik z dwóch tygodni, bo w nocy gra mniej osób. */
export const TAKEN = 500;
/** wolne: nikt w nic podobnego nie gra. start: są próby, najwyżej 500 graczy. zajete: któraś podobna gra ma lub niedawno miała więcej. */
export function verdict(list, peak = 0) {
  const top = Math.max(peak, ...list.map(item => item.playing), 0);
  return top > TAKEN ? "zajete" : top >= 30 || list.some(item => item.near === 2) ? "start" : "wolne";
}
/** Przelicza zapisany wynik według obecnych zasad, także ten sprzed zmiany progu. */
export function settle(rb) {
  if (!rb) return rb;
  const now = Date.now(), recent = (rb.h ?? []).filter(([time]) => now - time < 14 * DAY);
  rb.peak = Math.max(0, ...recent.map(([, top]) => top), ...rb.list.map(item => item.playing));
  rb.status = verdict(rb.list, rb.peak);
  return rb;
}
/** Największa podobna gra, tę wymieniam z nazwy. */
export const rival = rb => [...(rb?.list ?? [])].sort((a, b) => b.playing - a.playing)[0] ?? null;
/**
 * Sprawdza pomysł. Zwykle pyta o jedną frazę (za każdym razem inną) i dokłada znalezione gry do poprzednich, a przy nowym alercie o wszystkie naraz.
 * Gracze i wizyty znanych już gier odświeżają się zawsze.
 */
export async function check(name, text, before = null, now = Date.now(), thorough = false) {
  const idea = essence(name, text), asked = phrases(name, idea), turn = before?.turn ?? 0, seen = new Map();
  let answers = 0;
  for (const phrase of thorough ? asked : [asked[turn % asked.length]]) try { for (const item of await search(phrase)) if (!seen.has(item.universeId)) seen.set(item.universeId, item); answers++; } catch { if (over()) break; }
  if (!answers && !before) return null;
  for (const item of charts.list) if (!seen.has(item.universeId)) seen.set(item.universeId, item);
  const first = [...seen.values()].map(item => ({ item, near: alike(idea, item.name, item.description) })).filter(({ item, near }) => near || idea.core.some(word => words(item.name).map(stem).includes(word.key))).sort((a, b) => b.near - a.near || b.item.playerCount - a.item.playerCount).slice(0, 40);
  const old = new Map((before?.list ?? []).map(item => [item.id, item])), ids = [...new Set([...first.map(({ item }) => item.universeId), ...old.keys()])], real = await facts(ids).catch(() => new Map());
  const found = ids.map(id => {
    const more = real.get(id), item = seen.get(id), was = old.get(id), title = (more?.name ?? item?.name ?? was?.name ?? "").trim();
    return { id, place: more?.rootPlaceId ?? item?.rootPlaceId ?? was?.place, name: title, playing: more?.playing ?? item?.playerCount ?? was?.playing ?? 0, visits: more?.visits ?? was?.visits ?? null, created: Date.parse(more?.created) || was?.created || 0, near: more || item ? alike(idea, title, more?.description ?? item?.description) : was.near, img: was?.img };
  }).filter(item => item.near).sort((a, b) => b.near - a.near || b.playing - a.playing || (b.visits ?? 0) - (a.visits ?? 0));
  const list = [...found.filter(item => item.near === 2).slice(0, 7), ...found.filter(item => item.near === 1).slice(0, 5)];
  await icons(list);
  const h = [...(before?.h ?? []).filter(([time]) => now - time < 14 * DAY), [now, Math.max(0, ...list.map(item => item.playing))]].slice(-200), peak = Math.max(...h.map(([, top]) => top));
  return { at: answers ? now : before.at, turn: thorough ? asked.length : turn + (answers ? 1 : 0), status: verdict(list, peak), peak, h, list, q: asked[0], known: [...new Set([...(before?.known ?? []), ...found.filter(item => item.near === 2).map(item => item.id)])].slice(-200) };
}
export const checkMany = (jobs, width = 3) => each(jobs, width, job => job());
