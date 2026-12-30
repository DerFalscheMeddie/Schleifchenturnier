// Einstieg: entscheidet anhand der Adresse zwischen Startseite, Turnierseite und Spielerseite.
import { openHost } from "./host.js";
import { randomCode } from "./net.js";
import { openPlayer } from "./player.js";
import { deleteTournament, listJoined, listTournaments, loadTournament, saveTournament } from "./storage.js";
import { createTournament, isCode, parseTournament } from "./tournament.js";
import { $, attempt, confirmDialog, h, icon, showView, toast } from "./ui.js";

function go(hash) {
  location.hash = hash;
}

function route() {
  const [, mode, value] = location.hash.match(/^#(turnier|beitreten)=(.+)$/) ?? [];
  const code = value?.toUpperCase();
  if (mode === "beitreten" && isCode(code)) return openPlayer(code);
  if (mode === "turnier" && isCode(code)) return openSaved(code);
  return openStart();
}

function showMessage(title, text) {
  $("message-title").textContent = title;
  $("message-text").textContent = text;
  showView("view-message");
}

// Zwei Tabs mit demselben Turnier würden sich gegenseitig überschreiben. Die Sperre hält, bis der Tab zu ist.
function claimTab(code) {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    navigator.locks.request(`schleifchen-turnier-${code}`, { ifAvailable: true }, (lock) => {
      resolve(Boolean(lock));
      return lock ? new Promise(() => {}) : undefined;
    });
  });
}

async function openSaved(code) {
  // Direkt nach dem Neuladen kann die alte Seite die Sperre noch kurz halten.
  if (!await claimTab(code)) {
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    if (!await claimTab(code)) {
      showMessage("Schon geöffnet", "Dieses Turnier ist bereits in einem anderen Tab offen. Mach dort weiter oder schließe ihn und lade diese Seite neu.");
      return;
    }
  }
  try {
    const tournament = loadTournament(code);
    if (tournament) openHost(tournament);
    else showMessage("Turnier nicht gefunden", "In diesem Browser ist kein Turnier mit diesem Code gespeichert.");
  } catch (error) {
    showMessage("Turnier konnte nicht geladen werden", error.message);
  }
}

function openStart() {
  showView("view-start");
  $("create-form").onsubmit = (event) => {
    event.preventDefault();
    attempt(() => {
      const tournament = createTournament({ code: randomCode(), name: $("create-name").value.trim() || undefined });
      saveTournament(tournament);
      go(`turnier=${tournament.code}`);
    });
  };
  $("join-code-form").onsubmit = (event) => {
    event.preventDefault();
    const code = $("join-code").value.replace(/[\s-]/g, "").toUpperCase();
    if (isCode(code)) go(`beitreten=${code}`);
    else toast("Der Turniercode besteht aus 6 Buchstaben und Ziffern.");
  };
  $("import-file").onchange = async (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    try {
      let raw;
      try { raw = JSON.parse(await file.text()); } catch { throw new Error("Diese Datei ist kein gültiger Turnierstand."); }
      const tournament = parseTournament(raw);
      tournament.code ??= randomCode();
      if (listTournaments().some((entry) => entry.code === tournament.code)
        && !await confirmDialog("Stand ersetzen", "Dieses Turnier ist hier schon gespeichert. Soll der Stand aus der Datei ihn ersetzen?", "Ersetzen")) return;
      saveTournament(tournament);
      go(`turnier=${tournament.code}`);
    } catch (error) {
      toast(error.message);
    }
  };
  renderJoined();
  renderSaved();
}

function renderJoined() {
  $("joined-list").replaceChildren(...listJoined().map((entry) => h("a.btn.btn-light.border.text-start.text-truncate",
    { href: `#beitreten=${entry.code}` }, `Weiter als ${entry.player} (${entry.tournament})`)));
}

function renderSaved() {
  const saved = listTournaments();
  $("saved-section").hidden = saved.length === 0;
  $("saved-list").replaceChildren(...saved.map((entry) => h("div.list-group-item.d-flex.align-items-center.gap-3", {},
    h("div.me-auto.text-break", {}, h("strong", {}, entry.name),
      h("div.text-secondary.small", {}, `${entry.players} Spieler, ${entry.rounds} ${entry.rounds === 1 ? "Runde" : "Runden"}, zuletzt geändert ${new Date(entry.savedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}`)),
    h("a.btn.btn-primary", { href: `#turnier=${entry.code}` }, "Fortsetzen"),
    h("button.btn.btn-outline-danger", {
      type: "button", ariaLabel: `${entry.name} löschen`,
      onclick: async () => {
        if (await confirmDialog("Turnier löschen", `„${entry.name}“ wird mit allen Spielern und Ergebnissen aus diesem Browser gelöscht. Das lässt sich nicht rückgängig machen.`, "Löschen")) {
          deleteTournament(entry.code);
          renderSaved();
        }
      },
    }, icon("trash")))));
}

// Jede Ansicht startet mit frischem Zustand, deshalb lädt ein Wechsel die Seite neu.
window.addEventListener("hashchange", () => location.reload());
route();
