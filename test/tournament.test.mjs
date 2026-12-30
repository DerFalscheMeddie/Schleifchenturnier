// Aufruf im Ordner web: node --test
import assert from "node:assert/strict";
import test from "node:test";
import { applyDeviceAction, viewForDevice } from "../room.js";
import {
  GROUPS, addPlayer, createRound, createTournament, findPlayer, finishMatch, parseTournament,
  removePlayers, resetPlayerStats, setSettings,
} from "../tournament.js";

const KEY = "a".repeat(48);
const OTHER_KEY = "b".repeat(48);

function seeded(seed) {
  let state = seed + 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function withPlayers(count, courts, group = (i) => GROUPS[i % GROUPS.length]) {
  const tournament = createTournament({ code: "ABC234" });
  setSettings(tournament, courts, 10);
  for (let i = 0; i < count; i += 1) addPlayer(tournament, `Spieler ${i}`, group(i));
  return tournament;
}

function assertBalanced(tournament, match) {
  assert.equal(match.teamOne.length, 6);
  assert.equal(match.teamTwo.length, 6);
  for (const group of GROUPS) {
    const count = (team) => team.filter((id) => findPlayer(tournament, id).group === group).length;
    assert.ok(Math.abs(count(match.teamOne) - count(match.teamTwo)) <= 1, `${group} ungleich verteilt`);
  }
}

const everyone = (round) => round.matches.flatMap((match) => [...match.teamOne, ...match.teamTwo]);

test("Wertung und faire Rotation", () => {
  const tournament = withPlayers(13, 1);
  const first = createRound(tournament);
  assert.throws(() => createRound(tournament), /Schließe zuerst/);
  finishMatch(tournament, 0, 0, 21, 17);
  assert.throws(() => finishMatch(tournament, 0, 0, 1, 2), /bereits abgeschlossen/);
  for (const id of first.matches[0].teamOne) {
    const { loops, points, gamesPlayed } = findPlayer(tournament, id);
    assert.deepEqual([loops, points, gamesPlayed], [1, 26, 1]);
  }
  for (const id of first.matches[0].teamTwo) {
    const { loops, points, gamesPlayed } = findPlayer(tournament, id);
    assert.deepEqual([loops, points, gamesPlayed], [0, 17, 1]);
  }
  const second = createRound(tournament);
  assert.notDeepEqual(second.restingPlayers, first.restingPlayers);
});

// In Blöcken, damit sich die langsame Prüfung mit --test-name-pattern parallel starten lässt.
for (const block of [0, 5, 10]) test(`Drei Felder: ausgeglichen, niemand doppelt, Pausen gleich verteilt (Block ${block})`, () => {
  for (let seed = block; seed < block + 5; seed += 1) {
    const random = seeded(seed);
    const tournament = withPlayers(40, 3, () => GROUPS[Math.floor(random() * GROUPS.length)]);
    const paused = tournament.players[seed];
    paused.playingNextRound = false;
    for (let index = 0; index < 6; index += 1) {
      const round = createRound(tournament, random);
      assert.equal(round.matches.length, 3);
      assert.equal(new Set(everyone(round)).size, 36);
      assert.equal(round.restingPlayers.length, 4);
      assert.ok(round.restingPlayers.includes(paused.id));
      round.matches.forEach((match, i) => {
        assertBalanced(tournament, match);
        finishMatch(tournament, index, i, 25, 20);
      });
    }
    const games = tournament.players.filter((player) => player !== paused).map((player) => player.gamesPlayed);
    assert.ok(Math.max(...games) - Math.min(...games) <= 1);
  }
});

test("Zufällige Auslosung: alle spielen gleich viel, auch nach Pausen und bei späterem Beitritt", () => {
  for (const count of [13, 14, 23, 30, 40, 47]) {
    for (let seed = 0; seed < 20; seed += 1) {
      const random = seeded(seed * 100 + count);
      const tournament = withPlayers(count, 3);
      setSettings(tournament, 3, 10, "random");
      const play = (rounds) => {
        for (let i = 0; i < rounds; i += 1) {
          const round = createRound(tournament, random);
          assert.equal(new Set(everyone(round)).size, Math.min(3, Math.floor(count / 12)) * 12);
          round.matches.forEach((_, match) => finishMatch(tournament, tournament.rounds.length - 1, match, 25, 20));
        }
      };
      const spread = () => {
        const games = tournament.players.map((player) => player.gamesPlayed);
        return Math.max(...games) - Math.min(...games);
      };
      for (let i = 0; i < 4; i += 1) {
        play(1);
        assert.ok(spread() <= 1, `${count} Spieler: Unterschied ${spread()}`);
      }
      tournament.players[0].playingNextRound = false;
      play(2);
      tournament.players[0].playingNextRound = true;
      play(40);
      assert.ok(spread() <= 1, "Pause nicht aufgeholt");
    }
    if (count === 23) continue; // Zu 24. spielen alle in jeder Runde, dann kann niemand aufholen.
    for (let seed = 0; seed < 5; seed += 1) {
      const random = seeded(seed);
      const tournament = withPlayers(count, 3);
      setSettings(tournament, 3, 10, "random");
      for (let i = 0; i < 64; i += 1) {
        if (i === 4) addPlayer(tournament, "Nachzügler", "H3");
        const round = createRound(tournament, random);
        round.matches.forEach((_, match) => finishMatch(tournament, i, match, 25, 20));
      }
      const games = tournament.players.map((player) => player.gamesPlayed);
      assert.ok(Math.max(...games) - Math.min(...games) <= 1, `Nachzügler holt bei ${count} Spielern nicht auf`);
    }
  }
});

test("Zufällige Auslosung verteilt Mannschaften nicht, ausgeglichene schon", () => {
  let together = 0;
  for (let seed = 0; seed < 300; seed += 1) {
    const tournament = withPlayers(12, 1, (i) => (i < 2 ? "H5" : "H1"));
    setSettings(tournament, 1, 10, "random");
    const [match] = createRound(tournament, seeded(seed * 7919)).matches;
    const [first, second] = tournament.players;
    if (match.teamOne.includes(first.id) === match.teamOne.includes(second.id)) together += 1;
  }
  assert.ok(together > 100 && together < 175, `${together} von 300, erwartet etwa 136`); // 5 von 11
  assert.equal(parseTournament({ ...withPlayers(1, 1), drawMode: undefined }).drawMode, "balanced");
  assert.equal(parseTournament({ ...withPlayers(1, 1), drawMode: "random" }).drawMode, "random");
  assert.throws(() => setSettings(withPlayers(1, 1), 1, 10, "x"));
});

test("Zwei H5er spielen gegeneinander", () => {
  for (let seed = 0; seed < 100; seed += 1) {
    const tournament = withPlayers(12, 1, (i) => (i < 2 ? "H5" : i < 7 ? "H1" : "D2"));
    const [match] = createRound(tournament, seeded(seed)).matches;
    const [first, second] = tournament.players;
    assert.notEqual(match.teamOne.includes(first.id), match.teamOne.includes(second.id));
    assertBalanced(tournament, match);
  }
});

test("Weniger Spieler als Felder, zu wenige Spieler, ungültige Ergebnisse", () => {
  const tournament = withPlayers(30, 3, () => "H5");
  const round = createRound(tournament);
  assert.equal(round.matches.length, 2);
  assert.equal(round.restingPlayers.length, 6);
  for (const score of [-1, 1.5, NaN, 1000]) assert.throws(() => finishMatch(tournament, 0, 0, score, 2));
  assert.equal(round.matches[0].completed, false);
  assert.throws(() => createRound(withPlayers(11, 3)), /zwölf Spieler/);
});

test("Zurücksetzen und Löschen rechnen die Stats neu", () => {
  const tournament = withPlayers(24, 2);
  const [first, second] = createRound(tournament).matches;
  finishMatch(tournament, 0, 0, 10, 5);
  finishMatch(tournament, 0, 1, 3, 7);
  assert.equal(resetPlayerStats(tournament, first.teamOne), 1);
  assert.equal(tournament.players.reduce((sum, player) => sum + player.points, 0), 90);
  assert.equal(removePlayers(tournament, [second.teamOne[0]]), 1);
  assert.equal(tournament.players.length, 23);
  assert.equal(tournament.rounds.length, 0);
  assert.ok(tournament.players.every((player) => player.gamesPlayed === 0));
});

test("Speichern und Laden, auch ohne Turniercode wie bei der Windows-App", () => {
  const tournament = withPlayers(13, 1);
  tournament.players[0].playingNextRound = false;
  tournament.players[1].deviceKey = KEY;
  createRound(tournament);
  finishMatch(tournament, 0, 0, 3, 3);
  assert.deepEqual(parseTournament(JSON.parse(JSON.stringify(tournament))), tournament);
  const { code, name, ...legacy } = JSON.parse(JSON.stringify(tournament));
  assert.equal(parseTournament(legacy).code, null);
  assert.equal(parseTournament(legacy).players.reduce((sum, player) => sum + player.points, 0), 36);
  legacy.rounds[0].matches[0].teamOne[0] = "unbekannt";
  assert.throws(() => parseTournament(legacy), /kein gültiger Turnierstand/);
  assert.throws(() => parseTournament([]), /kein gültiger Turnierstand/);
});

test("Handy: beitreten, pausieren, wiedererkannt werden", () => {
  const tournament = withPlayers(12, 1);
  assert.equal(viewForDevice(tournament, KEY).player, null);
  applyDeviceAction(tournament, KEY, { type: "join", name: "  Marvin ", group: "H4" });
  applyDeviceAction(tournament, KEY, { type: "join", name: "Zweiter", group: "H4" });
  assert.equal(tournament.players.length, 13);
  assert.equal(viewForDevice(tournament, KEY).player.name, "Marvin");
  applyDeviceAction(tournament, KEY, { type: "playing", playing: false });
  assert.equal(viewForDevice(tournament, KEY).player.playing, false);
  const round = createRound(tournament);
  assert.ok(round.restingPlayers.includes(tournament.players[12].id));
  assert.equal(viewForDevice(tournament, KEY).round.court, null);
});

test("Handy: fremde Plätze und ungültige Daten werden abgelehnt", () => {
  const tournament = withPlayers(2, 1);
  const [player] = tournament.players;
  applyDeviceAction(tournament, KEY, { type: "claim", playerId: player.id });
  assert.throws(() => applyDeviceAction(tournament, OTHER_KEY, { type: "claim", playerId: player.id }), /anderen Handy/);
  assert.throws(() => applyDeviceAction(tournament, OTHER_KEY, { type: "join", name: "spieler 0", group: "H1" }), /bereits vorhanden/);
  assert.throws(() => applyDeviceAction(tournament, OTHER_KEY, { type: "join", name: { x: 1 }, group: "H1" }), /Spielernamen/);
  assert.throws(() => applyDeviceAction(tournament, OTHER_KEY, { type: "join", name: "Neu", group: "X9" }), /Mannschaft/);
  assert.throws(() => applyDeviceAction(tournament, OTHER_KEY, { type: "playing", playing: false }), /nicht mehr eingetragen/);
  assert.throws(() => applyDeviceAction(tournament, "kurz", { type: "join", name: "Neu", group: "H1" }), /nicht erkannt/);
  const view = JSON.stringify([viewForDevice(tournament, KEY), viewForDevice(tournament, OTHER_KEY)]);
  assert.ok(!view.includes(KEY), "Geräteschlüssel dürfen nicht an Handys gehen");
});
