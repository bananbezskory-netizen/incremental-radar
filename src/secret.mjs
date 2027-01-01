/**
 * Repozytorium jest publiczne, więc wszystko, co prywatne (telefony, ustawienia), leży w nim zaszyfrowane (AES-256-GCM).
 * Klucz zna tylko sekret RADAR_KLUCZ na GitHubie i telefon właściciela. Tym samym kluczem szyfrowane są polecenia z telefonu.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const KEY = (process.env.RADAR_KLUCZ || "").trim();
export const ready = /^[\w-]{40,}$/.test(KEY);
const derive = purpose => createHash("sha256").update(`${purpose}|${KEY}`).digest();
export const topic = () => `ir-${derive("kanal").toString("hex").slice(0, 32)}`;

export function lock(value, purpose) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", derive(purpose), iv);
  return Buffer.concat([iv, cipher.update(JSON.stringify(value), "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}
export function unlock(text, purpose) {
  const data = Buffer.from(text, "base64"), cipher = createDecipheriv("aes-256-gcm", derive(purpose), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString("utf8"));
}
