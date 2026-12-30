// Spielerseite fürs Handy: beitreten, aktuelle Runde sehen, für die nächste Runde pausieren.
import { joinHub } from "./net.js";
import { deviceKey, lastProfile, rememberJoined } from "./storage.js";
import { GROUPS } from "./tournament.js";
import { $, groupBadge, h, icon, showView, toast } from "./ui.js";

export function openPlayer(code) {
  let status = "connecting";
  let failures = 0;
  let view = null;
  let pending = false; // Aktion ist unterwegs, Antwort steht noch aus
  let pendingTimer = null;
  let mode = null; // Was gerade auf dem Bildschirm steht
  let openPlayersShown = "";

  showView("view-player");
  const hub = joinHub({
    code,
    key: deviceKey(code),
    onView(next) {
      view = next;
      setPending(false);
      if (view.player) rememberJoined(code, { name: view.player.name, group: view.player.group }, view.tournament);
      render();
    },
    onError(message) {
      setPending(false);
      toast(message);
      render();
    },
    onStatus(next, count) {
      status = next;
      failures = count;
      if (status !== "online") setPending(false);
      render();
    },
  });

  function setPending(value) {
    pending = value;
    clearTimeout(pendingTimer);
    if (value) pendingTimer = setTimeout(() => { pending = false; render(); }, 6000);
  }

  function send(message) {
    if (!hub.send(message)) {
      toast("Gerade keine Verbindung zur Turnierseite. Versuche es gleich noch einmal.");
      return;
    }
    setPending(true);
    render();
  }

  function render() {
    const online = status === "online";
    $("player-online").className = `badge rounded-pill ms-auto text-bg-${online ? "success" : "warning"}`;
    $("player-online").textContent = online ? "Verbunden" : "Verbinde …";
    $("player-tournament").textContent = view?.tournament ?? "Schleifchenturnier";
    if (!view) return renderWaiting();
    if (view.player) return renderPlayer(online);
    return renderJoin(online);
  }

  function show(nextMode, ...children) {
    mode = nextMode;
    $("player-content").replaceChildren(...children);
  }

  function unreachableHint() {
    return h("div.alert.alert-warning", {},
      "Die Turnierseite ist nicht erreichbar. Ist sie am Rechner geöffnet und hat dein Handy Internet? Es wird automatisch weiter versucht.");
  }

  function renderWaiting() {
    show("waiting", h("div.text-center.py-5", {},
      h("div.spinner-border.text-primary.mb-3", { role: "status" }),
      h("p.fs-5", {}, `Turnier ${code} wird gesucht …`),
      failures >= 2 && unreachableHint(),
      failures >= 2 && h("a.btn.btn-outline-primary", { href: "./" }, "Anderen Code eingeben")));
  }

  function renderJoin(online) {
    const openPlayers = view.openPlayers ?? [];
    const signature = JSON.stringify(openPlayers);
    // Steht das Formular schon, nur den Knopf anpassen: Sonst ginge die Eingabe verloren.
    if (mode === "join" && signature === openPlayersShown) {
      for (const button of $("player-content").querySelectorAll("[data-send]")) button.disabled = !online || pending;
      return;
    }
    openPlayersShown = signature;
    const previousName = $("join-name")?.value;
    const previousGroup = document.querySelector("input[name=join-group]:checked")?.value;
    const claimOpen = document.querySelector("#player-content details")?.open ?? false;
    const profile = lastProfile();
    const selectedGroup = previousGroup ?? profile.group;
    const disabled = !online || pending;

    const form = h("form", {
      onsubmit: (event) => {
        event.preventDefault();
        const name = $("join-name").value.trim();
        const group = document.querySelector("input[name=join-group]:checked")?.value;
        if (!name) return toast("Bitte gib deinen Namen ein.");
        if (!group) return toast("Bitte wähle deine Mannschaft aus.");
        return send({ type: "join", name, group });
      },
    },
    h("h1.h3", {}, "Mitspielen"),
    h("p.text-secondary", {}, "Dein Handy wird mit deinem Namen verbunden. Danach kannst du hier selbst eine Pause einlegen."),
    h("label.form-label.fw-semibold", { htmlFor: "join-name" }, "Dein Name"),
    h("input.form-control.form-control-lg.mb-4", {
      id: "join-name", maxLength: 40, autocomplete: "given-name", value: previousName ?? profile.name ?? "", enterKeyHint: "done",
    }),
    h("fieldset.mb-4", {}, h("legend.form-label.fs-6.fw-semibold", {}, "Deine Mannschaft"),
      h("div.group-choice", {}, GROUPS.flatMap((group) => [
        h("input.btn-check", { type: "radio", name: "join-group", id: `join-${group}`, value: group, checked: group === selectedGroup }),
        h(`label.btn.btn-outline-primary${group === "D1" ? ".first-d" : ""}`, { htmlFor: `join-${group}` }, group),
      ]))),
    h("button.btn.btn-primary.btn-lg.w-100.py-3", { type: "submit", disabled, "data-send": "" }, "Turnier beitreten"));

    const claim = openPlayers.length > 0 && h("details.mt-4", { open: claimOpen },
      h("summary.fw-semibold.py-2", {}, "Ich stehe schon auf der Liste"),
      h("p.text-secondary.small", {}, "Tippe auf deinen Namen, um ihn mit diesem Handy zu verbinden."),
      h("div.list-group", {}, openPlayers.map((player) => h("button.list-group-item.list-group-item-action.d-flex.justify-content-between.py-3", {
        type: "button", disabled, "data-send": "", onclick: () => send({ type: "claim", playerId: player.id }),
      }, h("span.text-break", {}, player.name), groupBadge(player.group)))));
    show("join", form, claim || "");
  }

  function renderPlayer(online) {
    const { player, round } = view;
    const disabled = !online || pending;
    show("player",
      !online && failures >= 2 && unreachableHint() || "",
      h("div.d-flex.align-items-center.gap-2.mb-3", {}, h("h1.h3.mb-0.text-break", {}, player.name), groupBadge(player.group)),
      h(`button.btn.playing-toggle.btn-${player.playing ? "success" : "secondary"}`, {
        type: "button", disabled, role: "switch", ariaChecked: String(player.playing),
        onclick: () => send({ type: "playing", playing: !player.playing }),
      },
      icon(player.playing ? "check-circle-fill" : "pause-circle-fill"),
      player.playing ? " Nächste Runde: dabei" : " Nächste Runde: Pause",
      h("small", {}, player.playing ? "Tippen, um zu pausieren" : "Tippen, um wieder mitzuspielen")),
      roundCard(round),
      h("div.card.mt-3", {}, h("div.card-body", {},
        h("div.stats", {},
          h("div", {}, h("strong", {}, player.loops), "Schleifen"),
          h("div", {}, h("strong", {}, player.points), "Punkte"),
          h("div", {}, h("strong", {}, player.games), "Einsätze")),
        h("p.text-secondary.text-center.mb-0.mt-3", {},
          `Platz ${player.loopsPlace} nach Schleifen, Platz ${player.pointsPlace} nach Punkten (von ${player.total})`))));
  }

  function roundCard(round) {
    if (!round) {
      return h("div.card.mt-3", {}, h("div.card-body.text-center.text-secondary", {}, "Es wurde noch keine Runde ausgelost. Dein Team erscheint dann hier."));
    }
    if (round.court === null) {
      return h("div.card.mt-3", {}, h("div.card-body.text-center", {}, h("h2.h5", {}, `Runde ${round.number}`), h("p.mb-0", {}, "Du setzt in dieser Runde aus.")));
    }
    const team = (title, players) => h("div", {}, h("h3.h6.fw-bold", {}, title),
      h("ul.list-unstyled.mb-0", {}, players.map((entry) => h(`li${entry.me ? ".fw-bold" : ""}`, {}, entry.name, " ", groupBadge(entry.group)))));
    return h("div.card.mt-3", {}, h("div.card-body", {},
      h("p.text-secondary.mb-0", {}, `Runde ${round.number}`),
      h("h2.h3", {}, `Feld ${round.court}, Team ${round.team}`),
      round.score && h("p.fs-5", {}, `Ergebnis: ${round.score[0]} : ${round.score[1]}`),
      h("div.my-teams.mt-3", {}, team("Dein Team", round.own), team("Gegner", round.other))));
  }

  render();
}
