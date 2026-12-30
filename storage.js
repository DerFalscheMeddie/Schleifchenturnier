// Speicher in diesem Browser (localStorage). Bleibt nach Neuladen, Absturz und Neustart erhalten.
import { parseTournament } from "./tournament.js";
import { randomKey } from "./net.js";

const TOURNAMENT = "schleifchen.turnier.";
const DEVICE = "schleifchen.geraet.";
const PROFILE = "schleifchen.profil";
const COUNTDOWN = "schleifchen.countdown.";

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// ---------- Turnierseite ----------

/** Wirft einen Fehler, wenn der Browser nicht speichern kann. Der Aufrufer zeigt ihn an. */
export function saveTournament(tournament) {
  write(TOURNAMENT + tournament.code, { ...tournament, savedAt: Date.now() });
}

export function loadTournament(code) {
  const raw = read(TOURNAMENT + code);
  return raw ? parseTournament(raw) : null;
}

export function listTournaments() {
  return Object.keys(localStorage).filter((key) => key.startsWith(TOURNAMENT)).map((key) => {
    const raw = read(key);
    return {
      code: key.slice(TOURNAMENT.length),
      name: String(raw?.name ?? "Turnier"),
      players: raw?.players?.length ?? 0,
      rounds: raw?.rounds?.length ?? 0,
      savedAt: Number(raw?.savedAt) || 0,
    };
  }).sort((a, b) => b.savedAt - a.savedAt);
}

export function deleteTournament(code) {
  localStorage.removeItem(TOURNAMENT + code);
  localStorage.removeItem(COUNTDOWN + code);
}

export const loadCountdown = (code) => read(COUNTDOWN + code);
export function saveCountdown(code, value) {
  try { write(COUNTDOWN + code, value); } catch { /* Der Countdown läuft auch ohne Speicher weiter. */ }
}

// ---------- Handy ----------

/** Geheimer Schlüssel dieses Geräts für ein Turnier. Daran erkennt die Turnierseite das Handy wieder. */
export function deviceKey(code) {
  const saved = read(DEVICE + code);
  if (typeof saved?.key === "string") return saved.key;
  const key = randomKey();
  try { write(DEVICE + code, { key, savedAt: Date.now() }); } catch { /* Dann gilt der Schlüssel nur bis zum Schließen. */ }
  return key;
}

export function rememberJoined(code, profile, tournamentName) {
  try {
    const saved = read(DEVICE + code);
    write(DEVICE + code, { ...saved, player: profile.name, tournament: tournamentName, savedAt: Date.now() });
    write(PROFILE, profile);
  } catch { /* Nur Komfort: Ohne Speicher muss der Name neu eingegeben werden. */ }
}

export const lastProfile = () => read(PROFILE) ?? {};

export function listJoined() {
  return Object.keys(localStorage).filter((key) => key.startsWith(DEVICE))
    .map((key) => ({ code: key.slice(DEVICE.length), ...read(key) }))
    .filter((entry) => entry.player)
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, 3);
}
