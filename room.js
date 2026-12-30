// Was Handys am Turnier dürfen: beitreten, sich einem Listeneintrag zuordnen, pausieren.
// Läuft auf der Turnierseite. Nachrichten kommen von fremden Geräten und werden deshalb geprüft.
import { addPlayer, findPlayer, ranking, roundCompleted } from "./tournament.js";

export const isDeviceKey = (key) => typeof key === "string" && /^[0-9a-f]{48}$/.test(key);

export function playerForDevice(tournament, key) {
  return tournament.players.find((player) => player.deviceKey === key) ?? null;
}

/** Führt eine Handy-Aktion aus und liefert einen kurzen Text für die Statuszeile. */
export function applyDeviceAction(tournament, key, message) {
  if (!isDeviceKey(key)) throw new Error("Dieses Gerät konnte nicht erkannt werden.");
  const own = playerForDevice(tournament, key);
  switch (message.type) {
    case "join": {
      if (own) return null; // Doppelt gesendet: Das Gerät ist schon zugeordnet.
      const player = addPlayer(tournament, message.name, message.group);
      player.deviceKey = key;
      return `${player.name} ist beigetreten.`;
    }
    case "claim": {
      if (own) return null;
      const player = findPlayer(tournament, message.playerId);
      if (player.deviceKey) throw new Error("Dieser Spieler ist schon mit einem anderen Handy verbunden.");
      player.deviceKey = key;
      return `${player.name} hat sein Handy verbunden.`;
    }
    case "playing": {
      if (!own) throw new Error("Du bist in diesem Turnier nicht mehr eingetragen.");
      own.playingNextRound = message.playing === true;
      return `${own.name} ${own.playingNextRound ? "spielt nächste Runde mit" : "pausiert nächste Runde"}.`;
    }
    default:
      throw new Error("Unbekannte Aktion.");
  }
}

/** Nur das, was dieses Handy anzeigen soll. Geräteschlüssel und interne Daten bleiben hier. */
export function viewForDevice(tournament, key) {
  const player = playerForDevice(tournament, key);
  if (!player) {
    return {
      tournament: tournament.name,
      player: null,
      openPlayers: tournament.players.filter((entry) => !entry.deviceKey)
        .map(({ id, name, group }) => ({ id, name, group })),
    };
  }
  const names = (ids) => ids.map((id) => {
    const { name, group } = findPlayer(tournament, id);
    return { name, group, me: id === player.id };
  });
  return {
    tournament: tournament.name,
    player: {
      name: player.name,
      group: player.group,
      playing: player.playingNextRound,
      games: player.gamesPlayed,
      loops: player.loops,
      points: player.points,
      loopsPlace: ranking(tournament, "loops").indexOf(player) + 1,
      pointsPlace: ranking(tournament, "points").indexOf(player) + 1,
      total: tournament.players.length,
    },
    round: roundFor(tournament, player, names),
  };
}

function roundFor(tournament, player, names) {
  const round = tournament.rounds.at(-1);
  if (!round) return null;
  const base = { number: tournament.rounds.length, completed: roundCompleted(round) };
  const court = round.matches.findIndex((match) => [...match.teamOne, ...match.teamTwo].includes(player.id));
  if (court < 0) return { ...base, court: null };
  const match = round.matches[court];
  const first = match.teamOne.includes(player.id);
  return {
    ...base,
    court: court + 1,
    team: first ? 1 : 2,
    own: names(first ? match.teamOne : match.teamTwo),
    other: names(first ? match.teamTwo : match.teamOne),
    score: match.completed ? [first ? match.scoreOne : match.scoreTwo, first ? match.scoreTwo : match.scoreOne] : null,
  };
}
