/**
 * Kiedy gra „zaczyna się wybijać”. Progi sprawdzone na 106 premierach z tagiem Incremental z grudnia 2026:
 * wczesny sygnał (10 recenzji w 3 h albo 30 w 24 h) złapał 17 z 17 gier, które doszły do 300 recenzji, zwykle 3 godziny po premierze.
 */
const DAY = 86400_000;
export const LEVELS = ["", "wczesny", "mocny", "eksplozja"];
export const THRESHOLDS = { early: { r3: 10, r24: 30, players: 300, demo: 300, wish: 15 }, strong: { r3: 20, r24: 60, players: 1500, demo: 1000 }, huge: { r24: 300, players: 5000 } };

export const plural = (n, one, few, many) => n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many;
export const number = n => Math.round(n).toLocaleString("pl-PL").replace(/\u00a0/g, " ").replace(/^(\d)(\d{3})$/, "$1 $2");
export const reviews = n => `${number(n)} ${plural(n, "recenzja", "recenzje", "recenzji")}`;
export const gamers = n => `${number(n)} ${plural(n, "gracz", "graczy", "graczy")}`;
const median = list => { const sorted = [...list].sort((a, b) => a - b), half = sorted.length >> 1; return sorted.length ? sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2 : 0; };

/** Zwykły dzień gry: mediana recenzji z 7 pełnych dni przed wczorajszym. */
export function usual(daily, now) {
  const today = Math.floor(now / DAY) * DAY, past = daily.filter(([day]) => day < today - DAY).slice(-7).map(([, up, down]) => up + down);
  return past.length >= 4 ? median(past) : null;
}
/** Gracze o tej samej porze wczoraj (±2 h), żeby nie pomylić wieczoru ze wzrostem. */
export function yesterday(history, now) {
  let best = null, gap = 2 * 3600_000;
  for (const [time, count] of history) { const off = Math.abs(now - DAY - time); if (count !== null && off <= gap) { gap = off; best = count; } }
  return best;
}
export function since(release, now) {
  const days = Math.floor((now + 3600_000) / DAY) - Math.floor((release + 3600_000) / DAY);
  return days <= 0 ? "premiera dzisiaj" : days === 1 ? "dzień po premierze" : days < 60 ? `${days} dni po premierze` : days < 700 ? `${Math.round(days / 30.4)} mies. po premierze` : `${Math.round(days / 365)} lat po premierze`;
}

/** Ocenia jedną grę. Zwraca poziom 0–3 i powody po polsku, od najważniejszego. */
export function judge(g, now = Date.now()) {
  const age = (now - g.rel) / DAY, why = [];
  let level = 0;
  const raise = (to, text) => { level = Math.max(level, to); if (!why.includes(text)) why.push(text); };
  const { early, strong, huge } = THRESHOLDS;

  if (g.soon || !g.rel || g.rel > now) {
    // Na Robloksie wygrywają ci, którzy zaczynają już przy demie, dlatego dla pasujących gier próg jest niższy.
    const p = g.demoPlayers ?? 0, low = g.fit >= 65 ? 100 : early.demo, fresh = g.demo24 ?? 0;
    if (fresh >= 20) raise(fresh >= 50 ? 2 : 1, `demo dostało ${reviews(fresh)} w ostatnie 24 h`);
    if (p >= low) raise(p >= strong.demo ? 2 : 1, `${gamers(p)} w demo`);
    if (g.wish && g.wish <= early.wish) raise(1, `${g.wish}. miejsce na listach życzeń wśród incrementali`);
    if (g.wish && g.wishBefore && g.wishBefore - g.wish >= 20 && g.wish <= 50) raise(1, `skok na listach życzeń z ${g.wishBefore}. na ${g.wish}. miejsce w tydzień`);
    return { level, why, grow: null };
  }

  const r3 = g.r3 ?? 0, r24 = g.r24 ?? 0, p = g.players ?? 0, was = yesterday(g.h ?? [], now), grow = was >= 50 ? p / was : null;
  const text24 = `${g.about ? "około " : ""}${reviews(r24)} w ostatnie 24 h`, text3 = `${reviews(r3)} w ostatnie 3 h`;
  if (age <= 14) {
    if (r24 >= strong.r24) raise(r24 >= huge.r24 ? 3 : 2, text24);
    else if (r24 >= early.r24) raise(1, text24);
    if (r3 >= strong.r3) raise(2, text3); else if (r3 >= early.r3) raise(1, text3);
    if (p >= early.players) raise(p >= huge.players ? 3 : p >= strong.players ? 2 : 1, `${gamers(p)} teraz`);
    if (g.top && g.top <= 12) raise(1, `${g.top}. miejsce sprzedaży wśród incrementali`);
  } else {
    const norm = g.usual ?? null, ratio = norm === null ? null : r24 / Math.max(2, norm), need = g.off >= 15 ? 4 : 3;
    if (r24 >= 20 && ratio !== null && ratio >= need) raise(r24 >= strong.r24 ? 2 : 1, `${text24}, zwykle ${number(norm)} dziennie`);
    if (p >= huge.players && age <= 45 && !(g.peak >= huge.players)) raise(3, `${gamers(p)} teraz`);
  }
  if (age > 2 && grow !== null && p >= 250 && grow >= (g.off >= 15 ? 2.5 : 1.8)) raise(p >= 1000 && grow >= 2.5 ? 2 : 1, `${gamers(p)}, wczoraj o tej porze ${number(was)}`);
  if (level && p && !why.some(text => text.includes("gracz"))) why.push(`${gamers(p)} teraz`);
  return { level, why, grow };
}

/**
 * Okazja na Roblox według zasad właściciela: pasuje, ma podaną dokładną datę premiery albo wyszła najwyżej 30 dni temu i naprawdę jest teraz na topie.
 * O tym, czy na Robloksie nie ma już dużej podobnej gry, decyduje osobno wynik z roblox.mjs.
 */
export function timely(g, now = Date.now()) {
  if (!(g.fit >= 60) || !g.rel) return false;
  const days = (g.rel - now) / DAY;
  if (g.soon || g.rel > now) return Boolean(g.exact) && days < 120 && (g.demoPlayers >= 150 || g.demo24 >= 15 || (g.wish <= 10 && days < 60));
  return days > -30 && !(g.n >= 20 && g.pos < 65) && (g.level > 0 || (g.players >= 300 && g.r24 >= 15) || g.players >= 1000);
}
export const isChance = (g, now = Date.now()) => timely(g, now) && Boolean(g.rb) && g.rb.status !== "zajete";

/** Siła rozpędu do układania listy: świeże recenzje i gracze (1 recenzja dziennie to zwykle około 60 graczy). */
export function momentum(g, now = Date.now()) {
  if (g.soon || g.rel > now) return (g.demoPlayers ?? 0) / 60 + (g.wish ? Math.max(0, 40 - g.wish) : 0);
  const age = (now - g.rel) / DAY, extra = Math.max(0, (g.r3 ?? 0) * 8 - (g.r24 ?? 0)) / 2;
  return ((g.r24 ?? 0) + extra + Math.min(g.players ?? 0, 6000) / 60) * (age <= 2 ? 1.5 : age <= 7 ? 1.25 : age <= 14 ? 1 : 0.7) * (g.pos && g.pos < 50 ? 0.6 : 1);
}

/* ---------- motywy ---------- */

const THEMES = [
  ["Absurdalnie wielkie liczby", /\b(million|billion|trillion|quadrillion|quintillion|milion\w*|miliard\w*|bilion\w*|trylion\w*|kwadrylion\w*)\b|\b\d{1,3}(?:[ ,.]\d{3}){2,}\b/i],
  ["Planety, Ziemia, Księżyc", /\b(planet\w*|earth|moon|world ocean|galax\w*|black hole|ziemi\w*|księżyc\w*|galakty\w*|czarn\w+ dziur\w*)\b/i],
  ["Hordy, szkielety, zombie", /\b(skelet\w*|zombie\w*|horde\w*|undead|swarm\w*|szkielet\w*|hord\w*|nieumar\w*)\b/i],
  ["Kopanie i górnictwo", /\b(dig|digging|dug|hole|mine|miner|mining|shovel|kop\w+|łopat\w*|dziur\w*|górni\w*)\b/i],
  ["Sprzątanie i porządki", /\b(clean\w*|tidy\w*|scrub\w*|vacuum\w*|wash\w*|trash|junk|sprząt\w*|porząd\w*|śmiec\w*|odkurz\w*|czyszcz\w*|myj\w*)\b/i],
  ["Niszczenie na kawałki", /\b(smash\w*|shred\w*|crush\w*|destroy\w*|break\w*|demoli\w*|peel\w*|rozwal\w*|niszcz\w*|zniszcz\w*|rozbij\w*|obierz|obierać|zdzier\w*)\b/i],
  ["Jedzenie i pożeranie", /\b(eat\w*|devour\w*|swallow\w*|hungry|food|carrot\w*|potato\w*|drink\w*|pożer\w*|zjad\w*|jedz\w*|marchew\w*|ziemniak\w*|pij\w*)\b/i],
  ["Uprawa i zbieranie plonów", /\b(harvest\w*|farm\w*|grow\w*|crop\w*|grass|plon\w*|upraw\w*|farm\w*|traw\w*)\b/i],
];
const PLAIN = new Set([560542, 597, 4182, 492, 599, 9, 4305, 4191, 3871, 19, 21, 5350, 4252, 113, 493, 4195, 7250, 1654, 615955, 4166, 7481, 5716, 4234]);

/** Tagi o tym samym pokazuję raz, pod nazwą najmocniejszego. */
const KIN = [[1685, 3843, 3859, 7368, 128], [1667, 4878, 3978, 1721], [5981, 7332], [23491, 1239876]];
/** Co powtarza się wśród wybijających się gier częściej niż we wszystkich nowych incrementalach. */
export function themes(hot, all, names) {
  const found = [], share = (list, test) => list.filter(test).length / Math.max(1, list.length);
  const add = (name, kind, test) => {
    const games = hot.filter(test), base = share(all, test), here = games.length / Math.max(1, hot.length);
    if (games.length >= 3 && here >= base * 1.35) found.push({ name, kind, games: games.sort((a, b) => b.mom - a.mom).slice(0, 8).map(g => g.id), count: games.length, of: hot.length, here: Math.round(here * 100), base: Math.round(base * 100), weight: here * Math.log(here / Math.max(base, 0.01)) });
  };
  for (const [name, pattern] of THEMES) add(name, "temat", g => pattern.test(`${g.name} ${g.desc}`));
  const tags = new Set(hot.flatMap(g => g.tags.slice(0, 12)));
  for (const tag of tags) if (!PLAIN.has(tag) && names[tag]) { const kin = KIN.findIndex(group => group.includes(tag)); add(names[tag][0], kin < 0 ? `tag${tag}` : `kin${kin}`, g => g.tags.slice(0, 12).includes(tag)); }
  const seen = new Set();
  return found.sort((a, b) => b.weight - a.weight).filter(item => item.kind === "temat" || !seen.has(item.kind) && seen.add(item.kind)).slice(0, 12).map(({ weight, ...rest }) => rest);
}
