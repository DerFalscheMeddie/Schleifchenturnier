// Turnierseite für den Rechner. Hält den Turnierstand, speichert ihn und bedient die Handys.
import qrcode from "./vendor/qrcode.mjs";
import { startCountdown } from "./countdown.js";
import { startHub } from "./net.js";
import { applyDeviceAction, isDeviceKey, viewForDevice } from "./room.js";
import { saveTournament } from "./storage.js";
import {
  GROUPS, PLAYERS_PER_MATCH, addPlayer, availablePlayers, canDraw, compareNames, createRound, findPlayer,
  finishMatch, ranking, removePlayers, resetPlayerStats, roundCompleted, setSettings, usableCourts,
} from "./tournament.js";
import { $, attempt, confirmDialog, groupBadge, h, icon, showView, toast } from "./ui.js";

const DRAW_HINTS = {
  balanced: "Spieler derselben Mannschaft werden auf beide Teams verteilt, die Teams sind ähnlich stark und möglichst neu gemischt.",
  random: "Die Teams werden rein zufällig gelost, ohne Rücksicht auf Mannschaft und Stärke.",
};
const COLUMNS = [
  { key: "name", label: "Name", compare: compareNames },
  { key: "group", label: "Mannschaft", compare: (a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) },
  { key: "playingNextRound", label: "Spielt nächste Runde", compare: (a, b) => b.playingNextRound - a.playingNextRound },
  { key: "gamesPlayed", label: "Einsätze", number: true },
  { key: "loops", label: "Schleifen", number: true },
  { key: "points", label: "Punkte", number: true },
];

export function openHost(tournament) {
  const selected = new Set();
  const drafts = new Map(); // Noch nicht gespeicherte Punktzahlen, damit Neuzeichnen nichts löscht
  let sort = null; // { key, descending }; null = Reihenfolge der Anmeldung

  showView("view-host");
  document.title = `${tournament.name} – Schleifchenturnier`;
  $("host-name").textContent = tournament.name;
  $("add-group").append(...GROUPS.map((group) => new Option(group, group)));
  $("courts").value = tournament.courts;
  $("duration").value = tournament.durationMinutes;
  $("draw-mode").value = tournament.drawMode;

  const countdown = startCountdown(tournament.code, tournament.durationMinutes);
  const hub = startHub({
    code: tournament.code,
    isValidKey: isDeviceKey,
    viewFor: (key) => viewForDevice(tournament, key),
    onMessage(key, message) {
      const info = applyDeviceAction(tournament, key, message);
      // Runden nicht neu zeichnen: Am Rechner wird vielleicht gerade ein Ergebnis eingetippt.
      save(info);
      renderPlayers();
      renderAvailability();
      renderRanking();
      hub.push();
    },
    onChange() {
      renderOnline();
      renderPlayers();
    },
  });

  // ---------- Speichern und Zeichnen ----------

  function save(info) {
    try {
      saveTournament(tournament);
      const time = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      $("host-status").textContent = `${info ? `${info} ` : ""}Automatisch in diesem Browser gespeichert (${time} Uhr).`;
    } catch (error) {
      $("host-status").textContent = `Speichern fehlgeschlagen: ${error.message}`;
      toast("Speichern fehlgeschlagen. Lade den Stand über „Sichern“ als Datei herunter.");
    }
  }

  function changed(info) {
    save(info);
    renderAll();
    hub.push();
  }

  function renderAll() {
    renderPlayers();
    renderAvailability();
    renderRounds();
    renderDraw();
    renderRanking();
  }

  function renderOnline() {
    const badge = $("host-online");
    badge.className = `badge rounded-pill text-bg-${hub.online ? "success" : "warning"}`;
    badge.textContent = hub.online ? "Handys können beitreten" : "Verbinde …";
    badge.title = hub.online ? "" : "Ohne Verbindung läuft das Turnier hier weiter, neue Handys kommen aber nicht dazu.";
  }

  function renderPlayers() {
    const { players } = tournament;
    const available = availablePlayers(tournament);
    $("players-summary").textContent = players.length
      ? `${players.length} Spieler, ${available} spielen nächste Runde mit` : "Noch keine Spieler";
    for (const id of selected) if (!players.some((player) => player.id === id)) selected.delete(id);

    const all = h("input.form-check-input", {
      type: "checkbox", ariaLabel: "Alle auswählen", checked: players.length > 0 && selected.size === players.length,
      onchange: (event) => {
        selected.clear();
        if (event.target.checked) players.forEach((player) => selected.add(player.id));
        renderPlayers();
      },
    });
    $("players-head").replaceChildren(h("th", {}, all), ...COLUMNS.map((column) => {
      const active = sort?.key === column.key;
      return h(`th${column.number ? ".text-end" : ""}`, { ariaSort: active ? (sort.descending ? "descending" : "ascending") : null },
        h("button.sort-button", {
          type: "button",
          onclick: () => {
            sort = { key: column.key, descending: active ? !sort.descending : Boolean(column.number) };
            renderPlayers();
          },
        }, column.label, active && " ", active && icon(sort.descending ? "caret-down-fill" : "caret-up-fill")));
    }), h("th", {}, "Handy"));

    const rows = [...players];
    if (sort) {
      const column = COLUMNS.find((entry) => entry.key === sort.key);
      const compare = column.compare ?? ((a, b) => a[sort.key] - b[sort.key]);
      rows.sort((a, b) => (sort.descending ? -1 : 1) * compare(a, b) || compareNames(a, b));
    }
    const focused = document.activeElement?.id;
    $("players-body").replaceChildren(...rows.map(playerRow));
    if (!rows.length) {
      $("players-body").append(h("tr", {}, h("td.text-center.text-secondary.py-5", { colSpan: 8 },
        "Lass die Spieler den QR-Code scannen oder trage sie oben selbst ein.")));
    }
    if (focused?.startsWith("player-")) $(focused)?.focus();
  }

  function playerRow(player) {
    const connected = hub.isConnected(player.deviceKey);
    const label = `player-playing-${player.id}`;
    return h("tr", {},
      h("td", {}, h("input.form-check-input", {
        id: `player-select-${player.id}`, type: "checkbox", checked: selected.has(player.id), ariaLabel: `${player.name} auswählen`,
        onchange: (event) => {
          if (event.target.checked) selected.add(player.id); else selected.delete(player.id);
          renderPlayers();
        },
      })),
      h("td.fw-semibold.text-break", {}, player.name),
      h("td", {}, groupBadge(player.group)),
      h("td", {}, h("div.form-check.form-switch.mb-0", {},
        h("input.form-check-input", {
          id: label, type: "checkbox", role: "switch", checked: player.playingNextRound,
          onchange: (event) => {
            player.playingNextRound = event.target.checked;
            save();
            renderPlayers();
            renderAvailability();
            hub.push();
          },
        }),
        h("label.form-check-label", { htmlFor: label }, player.playingNextRound ? "Spielt" : "Pause"))),
      h("td.text-end", {}, player.gamesPlayed),
      h("td.text-end", {}, player.loops),
      h("td.text-end", {}, player.points),
      h("td.text-nowrap", {}, player.deviceKey
        ? h(`span.text-${connected ? "success" : "secondary"}`, {}, icon("phone"), connected ? " Verbunden" : " Zugeordnet")
        : h("span.text-secondary", {}, "–")));
  }

  function renderAvailability() {
    const wanted = Math.min(20, Math.max(1, Math.trunc(Number($("courts").value)) || 1));
    const available = availablePlayers(tournament);
    const usable = usableCourts(available, wanted);
    let text = `${available} von ${tournament.players.length} Spielern sind für die nächste Runde dabei: ${usable} von ${wanted} Feldern werden besetzt.`;
    if (usable < wanted) text += ` Für alle Felder fehlen noch ${wanted * PLAYERS_PER_MATCH - available} Spieler.`;
    $("availability").textContent = text;
  }

  function renderDrawHint() {
    $("draw-mode-hint").textContent = `${DRAW_HINTS[$("draw-mode").value]} Wer bisher am wenigsten gespielt hat, kommt zuerst dran.`;
  }

  function playerNames(ids) {
    return ids.map((id) => findPlayer(tournament, id).name).join(", ");
  }

  function restingText(round) {
    return round.restingPlayers.length ? `Pause: ${playerNames(round.restingPlayers)}` : "Niemand pausiert.";
  }

  function renderRounds() {
    const ready = canDraw(tournament);
    $("new-round").disabled = !ready;
    $("round-blocked").hidden = ready;
    const cards = tournament.rounds.map((round, roundIndex) => h("div.card.mb-3", {},
      h("div.card-header.d-flex.align-items-center", {},
        h("h2.h5.mb-0.me-auto", {}, `Runde ${roundIndex + 1}`),
        roundCompleted(round) ? h("span.badge.text-bg-success", {}, "Abgeschlossen") : h("span.badge.text-bg-warning", {}, "Läuft")),
      h("div", {}, round.matches.map((match, matchIndex) => matchRow(match, roundIndex, matchIndex))),
      h("div.card-footer.bg-white.text-secondary", {}, restingText(round)))).reverse();
    if (!cards.length) cards.push(h("p.text-center.text-secondary.py-5", {}, "Noch keine Runde. Füge mindestens zwölf Spieler hinzu."));
    $("rounds-list").replaceChildren(...cards);
  }

  function matchRow(match, roundIndex, matchIndex) {
    const scoreInput = (field, team) => {
      const key = `${roundIndex}-${matchIndex}-${field}`;
      return h("input.form-control.score-input", {
        type: "number", min: "0", max: "999", placeholder: "0", disabled: match.completed,
        value: match.completed ? match[field] : drafts.get(key) ?? "",
        ariaLabel: `Punkte Team ${team}, Feld ${matchIndex + 1}, Runde ${roundIndex + 1}`,
        oninput: (event) => drafts.set(key, event.target.value),
      });
    };
    const one = scoreInput("scoreOne", 1);
    const two = scoreInput("scoreTwo", 2);
    const won = (own, other) => (match.completed && own > other ? ".winner" : "");
    return h("form.match-row", {
      onsubmit: (event) => {
        event.preventDefault();
        attempt(() => {
          finishMatch(tournament, roundIndex, matchIndex, one.value === "" ? NaN : Number(one.value), two.value === "" ? NaN : Number(two.value));
          drafts.delete(`${roundIndex}-${matchIndex}-scoreOne`);
          drafts.delete(`${roundIndex}-${matchIndex}-scoreTwo`);
          changed(`Ergebnis Feld ${matchIndex + 1} gespeichert.`);
        });
      },
    },
    h("strong", {}, `Feld ${matchIndex + 1}`),
    h(`div.text-end${won(match.scoreOne, match.scoreTwo)}`, {}, playerNames(match.teamOne)),
    h("div.d-flex.align-items-center.gap-2.justify-content-center", {}, one, h("span", {}, ":"), two),
    h(`div${won(match.scoreTwo, match.scoreOne)}`, {}, playerNames(match.teamTwo)),
    match.completed
      ? h("span.text-success.text-center", {}, icon("check-circle-fill"), " Abgeschlossen")
      : h("button.btn.btn-primary", { type: "submit" }, "Ergebnis speichern"));
  }

  function renderDraw() {
    const round = tournament.rounds.at(-1);
    $("draw-title").textContent = round ? `Runde ${tournament.rounds.length}` : "Noch keine Runde ausgelost";
    $("draw-resting").textContent = round ? restingText(round) : "";
    const matches = round?.matches ?? [];
    $("draw-courts").style.setProperty("--columns", Math.min(3, Math.max(1, matches.length)));
    $("draw-courts").replaceChildren(...matches.map((match, index) => h("div.card.overflow-hidden", {},
      h("div.card-header", {}, `Feld ${index + 1}`),
      h("div.draw-teams", {}, [match.teamOne, match.teamTwo].map((team, teamIndex) => h("div", {},
        h("h3", {}, `Team ${teamIndex + 1}`),
        h("ul.list-unstyled.mb-0", {}, team.map((id) => findPlayer(tournament, id))
          .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || compareNames(a, b))
          .map((player) => h("li", {}, h("span", {}, player.name), groupBadge(player.group))))))))));
  }

  function renderRanking() {
    const key = $("ranking-points").checked ? "points" : "loops";
    $("ranking-body").replaceChildren(...ranking(tournament, key).map((player, index) => h("tr", {},
      h("td.text-end.fw-semibold", {}, index + 1),
      h("td.fw-semibold.text-break", {}, player.name),
      h("td", {}, groupBadge(player.group)),
      h("td.text-end", {}, player.gamesPlayed),
      h(`td.text-end${key === "loops" ? ".fw-bold" : ""}`, {}, player.loops),
      h(`td.text-end${key === "points" ? ".fw-bold" : ""}`, {}, player.points))));
  }

  // ---------- Bedienung ----------

  $("add-form").onsubmit = (event) => {
    event.preventDefault();
    attempt(() => {
      const player = addPlayer(tournament, $("add-name").value, $("add-group").value);
      $("add-name").value = "";
      changed(`${player.name} hinzugefügt.`);
    });
    $("add-name").focus();
  };

  async function changeHistory(title, text, action) {
    const ids = [...selected];
    if (!ids.length) {
      toast("Bitte zuerst mindestens einen Spieler auswählen.", "secondary");
      return;
    }
    if (!await confirmDialog(title, text)) return;
    attempt(() => {
      const removed = action(ids);
      drafts.clear(); // Die Spiele sind danach anders nummeriert.
      selected.clear();
      changed(`${title}: ${removed} zugehörige Spiele entfernt.`);
    });
  }

  $("reset-selected").onclick = () => changeHistory("Stats zurücksetzen",
    "Die Stats der Auswahl werden zurückgesetzt. Alle Spiele mit diesen Spielern werden aus der Historie entfernt; die Stats ihrer Mitspieler werden neu berechnet.",
    (ids) => resetPlayerStats(tournament, ids));
  $("remove-selected").onclick = () => changeHistory("Spieler löschen",
    "Die ausgewählten Spieler werden gelöscht. Zugehörige Spiele werden aus der Historie entfernt und die Stats der Mitspieler neu berechnet.",
    (ids) => removePlayers(tournament, ids));
  $("detach-selected").onclick = async () => {
    const players = tournament.players.filter((player) => selected.has(player.id) && player.deviceKey);
    if (!players.length) {
      toast("Wähle zuerst einen Spieler mit verbundenem Handy aus.", "secondary");
      return;
    }
    if (!await confirmDialog("Handy trennen", `${players.map((player) => player.name).join(", ")}: Danach kann sich ein anderes Handy mit dem Spieler verbinden. Stats und Spiele bleiben erhalten.`, "Trennen")) return;
    players.forEach((player) => { delete player.deviceKey; });
    selected.clear();
    changed("Handy getrennt.");
  };

  const applySettings = () => {
    setSettings(tournament, Number($("courts").value), Number($("duration").value), $("draw-mode").value);
    countdown.setMinutes(tournament.durationMinutes);
  };
  $("settings-form").onsubmit = (event) => {
    event.preventDefault();
    attempt(() => {
      applySettings();
      changed("Einstellungen übernommen.");
    });
  };
  $("courts").oninput = renderAvailability;
  $("draw-mode").onchange = renderDrawHint;
  $("new-round").onclick = () => attempt(() => {
    applySettings();
    createRound(tournament);
    drafts.clear();
    changed(`Runde ${tournament.rounds.length} ausgelost.`);
    showTab("tab-draw");
  });

  const showTab = (id) => window.bootstrap.Tab.getOrCreateInstance($(id)).show();
  $("nav-countdown").onclick = () => showTab("tab-countdown");
  $("ranking-loops").onchange = renderRanking;
  $("ranking-points").onchange = renderRanking;

  $("export").onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(tournament)], { type: "application/json" }));
    const date = new Date().toLocaleDateString("sv-SE");
    h("a", { href: url, download: `turnier-${date}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  $("host-exit").onclick = async () => {
    if (await confirmDialog("Zur Startseite", "Der Turnierstand bleibt gespeichert und lässt sich auf der Startseite fortsetzen. Solange die Turnierseite zu ist, sind die Handys nicht verbunden.", "Turnierseite verlassen")) {
      hub.stop();
      location.href = location.pathname;
    }
  };

  // ---------- QR-Code ----------

  const link = `${location.origin}${location.pathname}#beitreten=${tournament.code}`;
  const code = qrcode(0, "M");
  code.addData(link);
  code.make();
  for (const element of document.querySelectorAll("[data-qr]")) {
    // Das SVG besteht nur aus Kästchen; die Bibliothek bekommt keinen Text von außen.
    element.innerHTML = code.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    element.firstElementChild.setAttribute("aria-label", "QR-Code zum Beitreten");
  }
  for (const element of document.querySelectorAll("[data-code]")) element.textContent = tournament.code;
  for (const element of document.querySelectorAll("[data-link]")) element.textContent = link;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  for (const element of document.querySelectorAll("[data-local]")) element.hidden = !local;
  $("copy-link").onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast("Link kopiert.", "success");
    } catch {
      toast("Kopieren nicht möglich. Markiere den Link und kopiere ihn von Hand.");
    }
  };

  // Der Rechner soll während des Turniers nicht einschlafen, sonst reißen die Verbindungen ab.
  const keepAwake = () => {
    if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => {});
  };
  document.addEventListener("visibilitychange", keepAwake);
  keepAwake();

  renderOnline();
  renderDrawHint();
  save();
  renderAll();
}
