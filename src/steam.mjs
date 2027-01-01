/** Publiczne dane Steama: wyszukiwarka sklepu, karty gier, liczba graczy i recenzje. Bez konta i bez klucza. */
import { log } from "./store.mjs";

const STORE = process.env.IR_STORE || "https://store.steampowered.com", API = process.env.IR_API || "https://api.steampowered.com";
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
export const TAG = 560542;            // „Incremental” w sklepie Steam
export const net = { ok: 0, failed: 0, last: "" };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let calm = 0;                         // do tej chwili nie pytam, bo Steam poprosił o przerwę

export async function get(url, { json = true, missing = null, tries = 3, accept = "" } = {}) {
  for (let attempt = 1; ; attempt++) {
    if (calm > Date.now()) await pause(calm - Date.now());
    try {
      const response = await fetch(url, { headers: { "User-Agent": AGENT, "Accept-Language": "en", ...(accept ? { Accept: accept } : {}) }, signal: AbortSignal.timeout(25_000) });
      if (response.status === 404) { net.ok++; return missing; }
      if (response.status === 429) calm = Date.now() + 30_000 * attempt;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const answer = json ? await response.json() : await response.text();
      net.ok++;
      return answer;
    } catch (error) {
      if (attempt >= tries) { net.failed++; net.last = `${new URL(url).pathname}: ${error.message}`; throw error; }
      await pause(1200 * attempt);
    }
  }
}

/** Uruchamia zadania po kilka naraz. Błąd jednego nie zatrzymuje reszty. */
export async function each(list, width, job) {
  const queue = [...list];
  let failures = 0;
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
    while (queue.length) { const item = queue.shift(); try { await job(item); } catch (error) { if (++failures <= 2) log("Steam", String(item).slice(0, 40), error); } }
  }));
  return failures;
}

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
export const unescape = text => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, code) => entities[code] ?? (/^#x/i.test(code) ? String.fromCodePoint(parseInt(code.slice(2), 16)) : code[0] === "#" ? String.fromCodePoint(Number(code.slice(1))) : all));

/** Jedna strona wyników wyszukiwania (do 100 gier) w kolejności, w jakiej podaje je Steam. */
export async function search(options, start = 0, count = 100) {
  const query = new URLSearchParams({ query: "", start, count, infinite: 1, cc: "pl", l: "english", tags: TAG, ...options });
  const answer = await get(`${STORE}/search/results/?${query}`);
  if (typeof answer?.results_html !== "string") throw new Error("Steam zmienił format wyszukiwarki.");
  return answer.results_html.split("<a href=").slice(1).map(row => ({
    id: Number(/data-ds-appid="(\d+)"/.exec(row)?.[1] ?? 0),
    name: unescape((/<span class="title">([\s\S]*?)<\/span>/.exec(row)?.[1] ?? "").trim()),
    date: Date.parse(`${/search_released[^>]*>\s*([\s\S]*?)\s*</.exec(row)?.[1] ?? ""} UTC`) || 0,
  })).filter(item => item.id);
}

const image = (assets, name) => assets?.[name] && assets.asset_url_format ? `https://shared.akamai.steamstatic.com/store_item_assets/${assets.asset_url_format.replace("${FILENAME}", assets[name])}` : "";
const polish = text => /[ąćęłńśźż]|\b(gra|się|jest|oraz|które|twoj|nie)\b/i.test(text);

/** Karty gier po 100 naraz: opis, tagi, recenzje, premiera, cena, dema. */
export async function cards(ids) {
  const found = new Map(), packs = [];
  for (let i = 0; i < ids.length; i += 100) packs.push(ids.slice(i, i + 100));
  await each(packs, 3, async pack => {
    const input = { ids: pack.map(appid => ({ appid })), context: { language: "polish", country_code: "PL" }, data_request: { include_reviews: true, include_basic_info: true, include_release: true, include_tag_count: 20, include_assets: true } };
    const answer = await get(`${API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    for (const item of answer?.response?.store_items ?? []) {
      if (item.success !== 1 || !item.appid) continue;
      const reviews = item.reviews?.summary_filtered ?? {}, price = item.best_purchase_option, desc = unescape(item.basic_info?.short_description ?? "").replace(/\s+/g, " ").trim();
      found.set(item.appid, {
        id: item.appid, name: item.name ?? "", desc, pl: polish(desc), by: item.basic_info?.developers?.[0]?.name ?? "",
        tags: item.tagids ?? [], rel: (item.release?.steam_release_date ?? 0) * 1000, soon: Boolean(item.is_coming_soon || item.release?.is_coming_soon),
        exact: !(item.is_coming_soon || item.release?.is_coming_soon) || item.release?.coming_soon_display === "date_full",
        n: reviews.review_count ?? 0, pos: reviews.percent_positive ?? 0, img: image(item.assets, "header"),
        price: item.is_free ? "za darmo" : price?.formatted_final_price ?? "", off: price?.discount_pct ?? 0,
        demo: item.related_items?.demo_appid?.[0] ?? 0, parent: item.related_items?.parent_appid ?? 0, kind: item.type ?? 0,
      });
    }
  });
  return found;
}

/** Angielskie opisy. Po nich rozpoznaję pomysł na grę i szukam podobnych na Robloksie. */
export async function english(ids) {
  const found = new Map(), packs = [];
  for (let i = 0; i < ids.length; i += 100) packs.push(ids.slice(i, i + 100));
  await each(packs, 3, async pack => {
    const input = { ids: pack.map(appid => ({ appid })), context: { language: "english", country_code: "US" }, data_request: { include_basic_info: true } };
    const answer = await get(`${API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    for (const item of answer?.response?.store_items ?? []) if (item.success === 1 && item.appid) found.set(item.appid, unescape(item.basic_info?.short_description ?? "").replace(/\s+/g, " ").trim());
  });
  return found;
}

/** Ilu ludzi gra w tej chwili. null oznacza, że Steam nie podaje tej liczby (np. gra przed premierą). */
export async function players(id) {
  const answer = await get(`${API}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${id}`);
  return answer?.response?.player_count ?? null;
}

/** Nowe recenzje z ostatnich 3 i 24 godzin, liczone z ich dat. Czytam najnowsze, aż miną 24 godziny albo 5 stron. */
export async function fresh(id, now = Date.now()) {
  const times = [], day = now / 1000 - 86400;
  let cursor = "*";
  for (let page = 0; page < 5; page++) {
    const answer = await get(`${STORE}/ajaxappreviews/${id}?filter=recent&language=all&purchase_type=all&num_per_page=100&cursor=${encodeURIComponent(cursor)}`);
    const list = answer?.reviews ?? [];
    times.push(...list.map(item => item.timestamp_created));
    if (list.length < 100 || Math.min(...times) < day || !answer.cursor || answer.cursor === cursor) break;
    cursor = answer.cursor;
  }
  const within = hours => times.filter(time => time > now / 1000 - hours * 3600).length, oldest = Math.min(...times);
  const full = times.length && oldest >= day && times.length >= 500 ? Math.round(times.length / Math.max(1, (now / 1000 - oldest) / 86400)) : 0;
  return { r3: within(3), r24: full || within(24), about: Boolean(full) };
}

/** Recenzje dzień po dniu z ostatnich 30 dni: [dzień, na plus, na minus]. */
export async function daily(id) {
  const answer = await get(`${STORE}/appreviewhistogram/${id}?l=english`);
  return (answer?.results?.recent ?? []).map(item => [item.date * 1000, item.recommendations_up, item.recommendations_down]).sort((a, b) => a[0] - b[0]);
}

/** Polskie i angielskie nazwy tagów. */
export async function tagNames() {
  const [pl, en] = await Promise.all(["polish", "english"].map(language => get(`${STORE}/tagdata/populartags/${language}`)));
  const names = {};
  for (const tag of en) names[tag.tagid] = [tag.name, tag.name];
  for (const tag of pl) names[tag.tagid] = [tag.name, names[tag.tagid]?.[1] ?? tag.name];
  return names;
}
