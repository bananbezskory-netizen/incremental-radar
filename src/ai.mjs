/** Opcjonalne streszczenie po polsku z Gemini. Działa tylko po wpisaniu własnego klucza w Ustawieniach. */
import { log } from "./store.mjs";

const HOST = process.env.IR_GEMINI || "https://generativelanguage.googleapis.com";
const ask = async (path, key, body) => {
  const response = await fetch(`${HOST}/v1beta/${path}`, { method: body ? "POST" : "GET", headers: { "x-goog-api-key": key, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer?.error?.message?.slice(0, 160) || `HTTP ${response.status}`);
  return answer;
};
/** Najnowszy szybki model, do którego klucz ma dostęp. */
export async function pickModel(key) {
  const { models = [] } = await ask("models?pageSize=1000", key);
  const fit = models.filter(model => model.supportedGenerationMethods?.includes("generateContent")).map(model => model.name).filter(name => /^models\/gemini-[\d.]+-flash(-lite)?$/.test(name));
  const score = name => parseFloat(/gemini-([\d.]+)/.exec(name)[1]) * 10 + (name.endsWith("lite") ? 1 : 0);
  const best = fit.sort((a, b) => score(b) - score(a))[0];
  if (!best) throw new Error("Ten klucz nie ma dostępu do szybkich modeli Gemini.");
  return best;
}
export async function describe(game, tags, settings) {
  if (!settings.gemini || !settings.model) return null;
  const prompt = `Opisz po polsku grę ze Steama komuś, kto szuka trendów wśród gier incremental. Użyj tylko podanych danych, niczego nie dopisuj.
Nazwa: ${game.name}
Opis ze sklepu: ${game.desc}
Tagi: ${tags.join(", ")}
Zwróć JSON: {"opis": "co się w tej grze robi, najwyżej 140 znaków", "haczyk": "co może w niej przyciągać graczy, najwyżej 140 znaków"}`;
  try {
    const answer = await ask(`${settings.model}:generateContent`, settings.gemini, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.3 } });
    const made = JSON.parse(answer.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("") ?? "");
    return typeof made.opis === "string" && made.opis ? { opis: made.opis.slice(0, 220), haczyk: String(made.haczyk ?? "").slice(0, 220) } : null;
  } catch (error) {
    log("Gemini", error);
    return null;
  }
}
