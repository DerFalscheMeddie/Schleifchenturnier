// Vermittlungsserver für den Verbindungsaufbau zwischen Handys und Turnierseite.
//
// null = kostenloser öffentlicher Server von PeerJS (0.peerjs.com, ohne Verfügbarkeitsgarantie).
// Eigener Server, zum Beispiel: { host: "vermittlung.example.de", port: 443, path: "/", secure: true }
export const peerServer = null;

// null = voreingestellte STUN- und TURN-Server von PeerJS.
// Eigene Server, zum Beispiel: [{ urls: "turn:turn.example.de:3478", username: "…", credential: "…" }]
export const iceServers = null;
