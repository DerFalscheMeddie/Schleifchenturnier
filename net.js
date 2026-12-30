// Verbindung zwischen Turnierseite (Host) und Handys: WebRTC-Datenkanäle über PeerJS.
// Der Vermittlungsserver bringt die Geräte nur zusammen, das Turnier selbst liegt auf der Turnierseite.
import { iceServers, peerServer } from "./config.js";

const PEER_PREFIX = "schleifchenturnier-";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PING_MS = 4000;
const LOST_MS = 14000;
const CONNECT_TIMEOUT_MS = 15000;
const RETRY_MS = 2500;
const MAX_RETRY_MS = 10000;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function randomCode() {
  // 256 ist durch 32 teilbar, die Zeichen sind also gleich wahrscheinlich.
  return [...crypto.getRandomValues(new Uint8Array(6))].map((byte) => CODE_ALPHABET[byte % 32]).join("");
}

export function randomKey() {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---------- Turnierseite ----------

/**
 * Nimmt Handys an und verbindet sich bei Störungen von selbst neu.
 * onMessage(key, message) liefert die Antwort-Ansicht über push(); Fehler gehen an das Handy zurück.
 */
export function startHub({ code, isValidKey, viewFor, onMessage, onChange }) {
  const connections = new Map(); // Verbindung -> Geräteschlüssel
  let peer = null;
  let online = false;
  let stopped = false;

  const setOnline = (value) => {
    if (online === value) return;
    online = value;
    onChange();
  };

  function accept(conn) {
    let key = null;
    const drop = () => {
      stopWatchdog();
      conn.close();
      if (connections.delete(conn)) onChange();
    };
    const stopWatchdog = watchConnection(conn, drop);
    conn.on("close", drop);
    conn.on("error", drop);
    conn.on("data", (message) => {
      if (stopped || !message || typeof message !== "object" || message.type === "ping") return;
      if (message.type === "hello") {
        if (key || !isValidKey(message.key)) return;
        key = message.key;
        connections.set(conn, key);
        send(conn, { type: "view", view: viewFor(key) });
        onChange();
        return;
      }
      if (!key) return;
      try {
        onMessage(key, message);
      } catch (error) {
        send(conn, { type: "error", message: error.message });
        send(conn, { type: "view", view: viewFor(key) });
      }
    });
  }

  async function run() {
    let delay = RETRY_MS;
    while (!stopped) {
      try {
        // Nach dem Neuladen hält der Vermittlungsserver die alte Kennung noch kurz belegt.
        peer = await openPeer(PEER_PREFIX + code);
        if (stopped) { peer.destroy(); return; }
        peer.on("connection", accept);
        delay = RETRY_MS;
        setOnline(true);
        await new Promise((resolve) => { peer.once("disconnected", resolve); peer.once("close", resolve); });
        setOnline(false);
        // Bestehende Verbindungen laufen ohne Vermittlungsserver weiter; nur neue brauchen ihn.
        while (!stopped && !peer.destroyed) {
          if (peer.disconnected) peer.reconnect();
          await wait(RETRY_MS);
          if (peer.open && !peer.disconnected) {
            setOnline(true);
            await new Promise((resolve) => { peer.once("disconnected", resolve); peer.once("close", resolve); });
            setOnline(false);
          }
        }
      } catch {
        await wait(delay);
        delay = Math.min(delay * 1.5, MAX_RETRY_MS);
      }
    }
  }
  run();

  return {
    push() {
      for (const [conn, key] of connections) send(conn, { type: "view", view: viewFor(key) });
    },
    isConnected: (key) => Boolean(key) && [...connections.values()].includes(key),
    get online() { return online; },
    stop() {
      stopped = true;
      peer?.destroy();
    },
  };
}

// ---------- Handy ----------

/** Hält die Verbindung zur Turnierseite, bis stop() aufgerufen wird. */
export function joinHub({ code, key, onView, onError, onStatus }) {
  let session = null;
  let stopped = false;
  let wake = () => {};

  const onVisible = () => { if (document.visibilityState === "visible") wake(); };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onVisible);

  async function run() {
    let failures = 0;
    while (!stopped) {
      onStatus("connecting", failures);
      try {
        const lost = new Promise((resolve) => {
          session = { lost: resolve };
        });
        const { peer, conn } = await openSession(session.lost);
        if (stopped) { peer.destroy(); return; }
        session.conn = conn;
        failures = 0;
        onStatus("online", 0);
        await lost;
      } catch {
        failures += 1;
      }
      session = null;
      if (stopped) return;
      onStatus("connecting", failures);
      const delay = Math.min(RETRY_MS * 1.5 ** Math.max(0, failures - 1), MAX_RETRY_MS);
      await Promise.race([wait(delay), new Promise((resolve) => { wake = resolve; })]);
    }
  }

  async function openSession(onLost) {
    const peer = await openPeer();
    return new Promise((resolve, reject) => {
      let ready = false;
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stopWatchdog();
        peer.destroy();
        if (ready) onLost();
        else reject(new Error("Turnierseite nicht erreichbar."));
      };
      const timer = setTimeout(end, CONNECT_TIMEOUT_MS);
      const conn = peer.connect(PEER_PREFIX + code, { serialization: "json", reliable: true });
      const stopWatchdog = watchConnection(conn, () => { if (ready) end(); });
      // Steht die Verbindung, wird der Vermittlungsserver nicht mehr gebraucht.
      peer.on("error", () => { if (!ready) end(); });
      conn.on("open", () => send(conn, { type: "hello", key }));
      conn.on("close", end);
      conn.on("error", end);
      conn.on("data", (message) => {
        if (done || stopped) return;
        if (message?.type === "view") {
          if (!ready) {
            ready = true;
            clearTimeout(timer);
            resolve({ peer, conn });
          }
          onView(message.view);
        } else if (message?.type === "error") {
          onError(String(message.message).slice(0, 200));
        }
      });
    });
  }
  run();

  return {
    /** Liefert false, wenn gerade keine Verbindung besteht. */
    send(message) {
      if (!session?.conn?.open) return false;
      session.conn.send(message);
      return true;
    },
    stop() {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      session?.conn?.close();
      wake();
    },
  };
}

// ---------- Gemeinsam ----------

function openPeer(id) {
  const options = { debug: 0, ...peerServer, ...(iceServers && { config: { iceServers } }) };
  return new Promise((resolve, reject) => {
    const peer = id ? new window.Peer(id, options) : new window.Peer(options);
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(error);
    };
    const timer = setTimeout(() => fail(new Error("Zeitüberschreitung")), CONNECT_TIMEOUT_MS);
    peer.on("open", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(peer);
    });
    peer.on("error", fail);
  });
}

function send(conn, message) {
  if (conn.open) conn.send(message);
}

// Ein geschlossener Tab meldet sich nicht immer ab. Deshalb wird regelmäßig ein Lebenszeichen geschickt.
function watchConnection(conn, onSilent) {
  let lastSeen = Date.now();
  conn.on("data", () => { lastSeen = Date.now(); });
  const timer = setInterval(() => {
    if (Date.now() - lastSeen > LOST_MS) onSilent();
    else send(conn, { type: "ping" });
  }, PING_MS);
  return () => clearInterval(timer);
}
