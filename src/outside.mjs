/** Gry poza Steamem: IncrementalDB (co jest tam teraz popularne) i kanał RSS itch.io, o ile odpowiada na zwykłe zapytanie. */
import { get, unescape } from "./steam.mjs";
import { log } from "./store.mjs";

const DB = process.env.IR_DB || "https://www.incrementaldb.com", ITCH = process.env.IR_ITCH || "https://itch.io";
export const outside = { list: [], itch: "", at: 0 };

async function database() {
  const page = await get(`${DB}/popular`, { json: false, tries: 2 });
  const props = JSON.parse(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "{}").props?.pageProps ?? {};
  return (props.finalPopular ?? []).map((item, index) => ({
    key: `db:${item.urlid}`, name: item.name, desc: String(item.desc ?? "").replace(/\s+/g, " ").trim(), img: item.logo_thumb_url || item.logo_url || "", url: `https://www.incrementaldb.com/game/${item.urlid}`,
    from: "IncrementalDB", rank: index + 1, votes: (item.upvotes ?? 0) - (item.downvotes ?? 0), added: Date.parse(item.created_at) || 0, steam: Number(/steam\/apps\/(\d+)\//.exec(item.logo_url ?? "")?.[1] ?? 0),
  }));
}

async function itch() {
  const feed = await get(`${ITCH}/games/new-and-popular/tag-incremental.xml`, { json: false, tries: 1, accept: "application/rss+xml" });
  const pick = (text, tag) => unescape((new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1] ?? "").replace(/^<!\[CDATA\[|\]\]>$/g, "").trim());
  return feed.split("<item>").slice(1, 31).map((item, index) => ({
    key: `itch:${pick(item, "link")}`, name: pick(item, "plainTitle") || pick(item, "title").replace(/\s*\[[^\]]*\]/g, ""), desc: pick(item, "description").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300),
    img: pick(item, "imageurl"), url: pick(item, "link"), from: "itch.io", rank: index + 1, votes: 0, added: Date.parse(pick(item, "createDate") || pick(item, "pubDate")) || 0, steam: 0,
  })).filter(item => /^https:\/\/[\w-]+\.itch\.io\//.test(item.url));
}

/** Zwraca listę. Gdy jedno źródło nie odpowie, zostaje jego poprzednia zawartość. */
export async function readOutside() {
  const parts = await Promise.allSettled([database(), itch()]), old = outside.list;
  const list = parts.flatMap((part, index) => part.status === "fulfilled" ? part.value : old.filter(item => item.from === ["IncrementalDB", "itch.io"][index]));
  if (parts[0].status === "rejected") log("IncrementalDB", parts[0].reason);
  const problem = parts[1].status === "rejected" ? parts[1].reason.message : "";
  if (problem && problem !== outside.itch) log("itch.io nie wpuszcza programów:", problem);
  Object.assign(outside, { list, itch: problem, at: Date.now() });
  return list;
}
