// Turnierregeln: Spieler, Runden, Auslosung und Wertungen. Kein DOM, kein Netzwerk.
// Portiert aus der Java-App (Tournament.java, TeamGenerator.java); das Dateiformat ist dasselbe.

export const GROUPS = ["H1", "H2", "H3", "H4", "H5", "D1", "D2", "D3", "D4"];
export const PLAYERS_PER_TEAM = 6;
export const PLAYERS_PER_MATCH = PLAYERS_PER_TEAM * 2;
export const WIN_BONUS = 5;
/** Wie die Teams entstehen. Wer drankommt, richtet sich immer nach den bisherigen Einsätzen. */
export const DRAW_MODES = ["balanced", "random"];
const MAX_NAME_LENGTH = 40;

const MAX_ATTEMPTS = 40;
const SEARCH_BUDGET = 30_000; // Begrenzt die Rechenzeit: Bei vielen Spielern genügen weniger Versuche.
const GROUP_WEIGHT = 1_000_000;
const SERIES_WEIGHT = 10_000;
const STRENGTH_WEIGHT = 20;
const TEAMMATE_WEIGHT = 10;
const OPPONENT_WEIGHT = 3;

export function createTournament({ code, name = "Schleifchenturnier" }) {
  return { version: 1, code, name, courts: 3, durationMinutes: 10, drawMode: "balanced", players: [], rounds: [] };
}

// ---------- Spieler ----------

export function addPlayer(tournament, name, group) {
  const cleaned = cleanName(name);
  if (!cleaned) throw new Error("Bitte einen Spielernamen eingeben.");
  if (cleaned.length > MAX_NAME_LENGTH) throw new Error(`Der Name darf höchstens ${MAX_NAME_LENGTH} Zeichen lang sein.`);
  if (!GROUPS.includes(group)) throw new Error("Bitte eine Mannschaft auswählen.");
  if (tournament.players.some((player) => sameName(player.name, cleaned))) {
    throw new Error("Dieser Spielername ist bereits vorhanden.");
  }
  const player = { id: crypto.randomUUID(), name: cleaned, group, playingNextRound: true, gamesPlayed: 0, loops: 0, points: 0 };
  tournament.players.push(player);
  return player;
}

export function findPlayer(tournament, id) {
  const player = tournament.players.find((candidate) => candidate.id === id);
  if (!player) throw new Error("Spieler nicht gefunden.");
  return player;
}

export function availablePlayers(tournament) {
  return tournament.players.filter((player) => player.playingNextRound).length;
}

export function removePlayers(tournament, ids) {
  const removedMatches = removeHistory(tournament, new Set(ids), true);
  tournament.players = tournament.players.filter((player) => !ids.includes(player.id));
  recalculateStats(tournament);
  return removedMatches;
}

export function resetPlayerStats(tournament, ids) {
  const removedMatches = removeHistory(tournament, new Set(ids), false);
  recalculateStats(tournament);
  return removedMatches;
}

export function ranking(tournament, key) {
  return [...tournament.players].sort((a, b) => b[key] - a[key] || compareNames(a, b));
}

export function compareNames(a, b) {
  return a.name.localeCompare(b.name, "de", { sensitivity: "base" });
}

// ---------- Runden ----------

export function setSettings(tournament, courts, durationMinutes, drawMode = tournament.drawMode) {
  if (!isWhole(courts, 1, 20) || !isWhole(durationMinutes, 1, 180)) {
    throw new Error("Spielfelder: 1–20, Spieldauer: 1–180 Minuten.");
  }
  if (!DRAW_MODES.includes(drawMode)) throw new Error("Bitte eine Art der Auslosung auswählen.");
  tournament.courts = courts;
  tournament.durationMinutes = durationMinutes;
  tournament.drawMode = drawMode;
}

export function usableCourts(available, courts) {
  return Math.min(Math.floor(available / PLAYERS_PER_MATCH), courts);
}

export function roundCompleted(round) {
  return round.matches.every((match) => match.completed);
}

export function canDraw(tournament) {
  return tournament.rounds.length === 0 || roundCompleted(tournament.rounds.at(-1));
}

export function createRound(tournament, random = Math.random) {
  if (!canDraw(tournament)) throw new Error("Schließe zuerst alle Spiele der aktuellen Runde ab.");
  const roster = tournament.players.filter((player) => player.playingNextRound);
  const playingCount = usableCourts(roster.length, tournament.courts) * PLAYERS_PER_MATCH;
  if (playingCount < PLAYERS_PER_MATCH) {
    throw new Error("Für eine Runde müssen mindestens zwölf Spieler für den Einsatz markiert sein.");
  }
  // Wer seltener gespielt hat, kommt zuerst dran. Bei Gleichstand wird durchgewechselt oder gelost.
  const balanced = tournament.drawMode === "balanced";
  if (!balanced) shuffle(roster, random);
  const rotation = balanced ? tournament.rounds.length % roster.length : 0;
  const order = new Map(roster.map((player, i) => [player.id, (i - rotation + roster.length) % roster.length]));
  roster.sort((a, b) => a.gamesPlayed - b.gamesPlayed || order.get(a.id) - order.get(b.id));
  const playing = roster.slice(0, playingCount);
  const playingIds = new Set(playing.map((player) => player.id));
  const round = {
    matches: balanced ? drawBalanced(playing, tournament.rounds, random) : toMatches(shuffle(playing, random)),
    restingPlayers: tournament.players.map((player) => player.id).filter((id) => !playingIds.has(id)),
  };
  tournament.rounds.push(round);
  return round;
}

export function finishMatch(tournament, roundIndex, matchIndex, scoreOne, scoreTwo) {
  const match = tournament.rounds[roundIndex]?.matches[matchIndex];
  if (!match) throw new Error("Dieses Spiel gibt es nicht mehr.");
  if (match.completed) throw new Error("Dieses Spiel ist bereits abgeschlossen.");
  if (!isWhole(scoreOne, 0, 999) || !isWhole(scoreTwo, 0, 999)) {
    throw new Error("Bitte für beide Teams eine Punktzahl von 0 bis 999 eintragen.");
  }
  Object.assign(match, { scoreOne, scoreTwo, completed: true });
  recalculateStats(tournament);
}

// ---------- Laden ----------

/** Prüft einen gespeicherten Stand (auch die turnier.json der Windows-App) und baut ihn sauber neu auf. */
export function parseTournament(raw) {
  const fail = (reason) => { throw new Error(`Diese Datei ist kein gültiger Turnierstand: ${reason}`); };
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !Array.isArray(raw.players) || !Array.isArray(raw.rounds)) {
    fail("Aufbau unbekannt.");
  }
  const tournament = createTournament({
    code: isCode(raw.code) ? raw.code : null,
    name: cleanName(raw.name).slice(0, 60) || "Schleifchenturnier",
  });
  // Ältere Stände und die Windows-App kennen die Auswahl nicht und losen ausgeglichen.
  setSettings(tournament, raw.courts, raw.durationMinutes, DRAW_MODES.includes(raw.drawMode) ? raw.drawMode : "balanced");
  const known = new Set();
  for (const entry of raw.players) {
    if (typeof entry?.id !== "string" || !entry.id || known.has(entry.id)) fail("Spieler-ID fehlt oder ist doppelt.");
    if (!cleanName(entry.name) || !GROUPS.includes(entry.group)) fail("Name oder Mannschaft fehlt.");
    known.add(entry.id);
    const player = {
      id: entry.id, name: cleanName(entry.name), group: entry.group,
      playingNextRound: entry.playingNextRound !== false, gamesPlayed: 0, loops: 0, points: 0,
    };
    if (typeof entry.deviceKey === "string") player.deviceKey = entry.deviceKey;
    tournament.players.push(player);
  }
  for (const round of raw.rounds) {
    if (!Array.isArray(round?.matches) || !round.matches.length || !Array.isArray(round.restingPlayers)) fail("Runde unvollständig.");
    const used = new Set();
    const ids = (list) => {
      if (!Array.isArray(list)) fail("Team fehlt.");
      for (const id of list) {
        if (!known.has(id) || used.has(id)) fail("Spieler in einer Runde unbekannt oder doppelt.");
        used.add(id);
      }
      return [...list];
    };
    tournament.rounds.push({
      matches: round.matches.map((match) => {
        const teamOne = ids(match?.teamOne);
        const teamTwo = ids(match?.teamTwo);
        if (!teamOne.length || teamOne.length !== teamTwo.length) fail("Teams sind nicht gleich groß.");
        const completed = match.completed === true;
        if (completed && (!isWhole(match.scoreOne, 0, 999) || !isWhole(match.scoreTwo, 0, 999))) fail("Ergebnis fehlt.");
        return {
          teamOne, teamTwo, completed,
          scoreOne: completed ? match.scoreOne : null,
          scoreTwo: completed ? match.scoreTwo : null,
        };
      }),
      restingPlayers: ids(round.restingPlayers),
    });
  }
  recalculateStats(tournament);
  return tournament;
}

export function isCode(value) {
  return typeof value === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(value);
}

// ---------- Intern ----------

function cleanName(name) {
  return typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
}

function sameName(a, b) {
  return a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");
}

function isWhole(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function removeHistory(tournament, ids, removeResting) {
  let removedMatches = 0;
  tournament.rounds = tournament.rounds.map((round) => {
    const matches = round.matches.filter((match) => ![...match.teamOne, ...match.teamTwo].some((id) => ids.has(id)));
    removedMatches += round.matches.length - matches.length;
    return {
      matches,
      restingPlayers: removeResting ? round.restingPlayers.filter((id) => !ids.has(id)) : round.restingPlayers,
    };
  }).filter((round) => round.matches.length > 0);
  return removedMatches;
}

function recalculateStats(tournament) {
  const players = new Map(tournament.players.map((player) => [player.id, player]));
  for (const player of players.values()) Object.assign(player, { gamesPlayed: 0, loops: 0, points: 0 });
  const record = (team, score, won) => {
    for (const id of team) {
      const player = players.get(id);
      player.gamesPlayed += 1;
      player.points += score + (won ? WIN_BONUS : 0);
      if (won) player.loops += 1;
    }
  };
  for (const match of tournament.rounds.flatMap((round) => round.matches)) {
    if (!match.completed) continue;
    record(match.teamOne, match.scoreOne, match.scoreOne > match.scoreTwo);
    record(match.teamTwo, match.scoreTwo, match.scoreTwo > match.scoreOne);
  }
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Teilt die Reihenfolge der Spieler in Sechserteams und Spiele auf. */
function toMatches(players) {
  const team = (start) => players.slice(start, start + PLAYERS_PER_TEAM).map((player) => player.id);
  return Array.from({ length: players.length / PLAYERS_PER_MATCH }, (_, match) => ({
    teamOne: team(match * PLAYERS_PER_MATCH),
    teamTwo: team(match * PLAYERS_PER_MATCH + PLAYERS_PER_TEAM),
    scoreOne: null, scoreTwo: null, completed: false,
  }));
}

/**
 * Zufällige Aufstellung, die durch Tauschen verbessert wird, bis kein Tausch mehr hilft. Spieler derselben
 * Mannschaft landen dabei immer gleichmäßig in beiden Teams (Unterschied höchstens eins). Danach zählen
 * ähnliche Teamstärke und möglichst neue Mit- und Gegenspieler.
 */
function drawBalanced(players, rounds, random) {
  const size = players.length;
  const index = new Map(players.map((player, i) => [player.id, i]));
  const matrix = () => new Int32Array(size * size); // flach statt verschachtelt: wird sehr oft gelesen
  const teammates = matrix();
  const opponents = matrix();
  const count = (target, first, second) => {
    for (const a of first) {
      for (const b of second) {
        if (index.has(a) && index.has(b)) target[index.get(a) * size + index.get(b)] += 1;
      }
    }
  };
  for (const match of rounds.flatMap((round) => round.matches)) {
    count(teammates, match.teamOne, match.teamOne);
    count(teammates, match.teamTwo, match.teamTwo);
    count(opponents, match.teamOne, match.teamTwo);
    count(opponents, match.teamTwo, match.teamOne);
  }
  const groupIndex = players.map((player) => GROUPS.indexOf(player.group));
  const isMan = players.map((player) => player.group[0] === "H");
  const rank = players.map((player) => Number(player.group[1]));
  const excess = (difference) => Math.max(0, Math.abs(difference) - 1);
  const groupDifference = new Int32Array(GROUPS.length);
  const teamOf = (slot) => Math.floor(slot / PLAYERS_PER_TEAM);
  const matchOf = (slot) => Math.floor(slot / PLAYERS_PER_MATCH);

  function matchCost(slots, match) {
    const start = match * PLAYERS_PER_MATCH;
    groupDifference.fill(0);
    let menDifference = 0;
    let menStrength = 0;
    let womenStrength = 0;
    let cost = 0;
    for (let i = 0; i < PLAYERS_PER_MATCH; i += 1) {
      const player = slots[start + i];
      const sign = i < PLAYERS_PER_TEAM ? 1 : -1;
      groupDifference[groupIndex[player]] += sign;
      if (isMan[player]) {
        menDifference += sign;
        menStrength += sign * rank[player];
      } else {
        womenStrength += sign * rank[player];
      }
      for (let j = i + 1; j < PLAYERS_PER_MATCH; j += 1) {
        const other = slots[start + j];
        cost += (i < PLAYERS_PER_TEAM) === (j < PLAYERS_PER_TEAM)
          ? TEAMMATE_WEIGHT * teammates[player * size + other]
          : OPPONENT_WEIGHT * opponents[player * size + other];
      }
    }
    for (const difference of groupDifference) cost += GROUP_WEIGHT * excess(difference);
    // H- und D-Reihe werden nicht miteinander verglichen, sondern jede für sich ausgeglichen.
    cost += SERIES_WEIGHT * excess(menDifference);
    return cost + STRENGTH_WEIGHT * (menStrength ** 2 + womenStrength ** 2);
  }

  function improve(slots) {
    const costs = Array.from({ length: size / PLAYERS_PER_MATCH }, (_, match) => matchCost(slots, match));
    let improved = true;
    while (improved) {
      improved = false;
      for (let a = 0; a < size; a += 1) {
        for (let b = a + 1; b < size; b += 1) {
          if (teamOf(a) === teamOf(b)) continue;
          const matchA = matchOf(a);
          const matchB = matchOf(b);
          const same = matchA === matchB;
          [slots[a], slots[b]] = [slots[b], slots[a]];
          const costA = matchCost(slots, matchA);
          const costB = same ? costA : matchCost(slots, matchB);
          const before = same ? costs[matchA] : costs[matchA] + costs[matchB];
          if ((same ? costA : costA + costB) < before) {
            costs[matchA] = costA;
            costs[matchB] = costB;
            improved = true;
          } else {
            [slots[a], slots[b]] = [slots[b], slots[a]];
          }
        }
      }
    }
    return costs.reduce((sum, cost) => sum + cost, 0);
  }

  let best = null;
  let bestCost = Infinity;
  const attempts = Math.max(1, Math.min(MAX_ATTEMPTS, Math.floor(SEARCH_BUDGET / (size * size))));
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const slots = shuffle(players.map((_, i) => i), random);
    const cost = improve(slots);
    if (cost < bestCost) {
      bestCost = cost;
      best = slots;
    }
  }
  return toMatches(best.map((slot) => players[slot]));
}
