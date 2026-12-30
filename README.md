# Schleifchenturnier im Browser

Statische Web-App für GitHub Pages. Die Turnierseite läuft am Rechner, Spieler treten mit dem Handy per QR-Code bei. Es braucht keinen eigenen Server, kein Konto und keinen Build-Schritt.

## Ablauf

1. Am Rechner **Turnier erstellen**. Der QR-Code steht im Tab „Spieler“ und groß hinter dem Knopf „QR-Code“.
2. Spieler scannen ihn, geben Namen und Mannschaft ein und sind im Turnier. Wer schon auf der Liste steht, wählt sich unter „Ich stehe schon auf der Liste“ aus.
3. Jeder kann am Handy die nächste Runde aussetzen und sieht Feld, Team, Gegner und eigene Wertung. Dasselbe geht am Rechner über den Schalter in der Spielerliste.

Für die Auslosung gibt es im Tab „Turnier“ zwei Arten:

- **Ausgeglichen:** wie in der Windows-App. Mannschaften werden auf beide Teams verteilt, dann zählen ähnliche Stärke und neue Mit- und Gegenspieler.
- **Komplett zufällig:** Teams ohne Rücksicht auf Mannschaft und Stärke.

In beiden Arten kommt zuerst dran, wer bisher am wenigsten gespielt hat. Wer später dazukommt oder pausiert hat, holt also auf.

Wertungen und Countdown funktionieren wie in der Windows-App. Deren `turnier.json` lässt sich auf der Startseite laden.

## Gut zu wissen

- Der Turnierstand liegt im Browser des Rechners (localStorage). Die Turnierseite muss offen bleiben; nach Neuladen oder Neustart geht es im selben Browser über „Fortsetzen“ weiter. „Sichern“ lädt den Stand als Datei herunter.
- Die gesicherte Datei enthält Namen und Geräteschlüssel. Nicht in dieses Repository legen.
- Ein Handy wird an einem zufälligen Schlüssel erkannt, der in seinem Browser gespeichert ist. Bei einem neuen Handy, gelöschten Browserdaten oder privatem Modus: Spieler am Rechner auswählen, „Handy trennen“, dann wählt er sich am Handy unter „Ich stehe schon auf der Liste“ neu aus.
- Handys und Rechner brauchen Internet. Verbunden werden sie über WebRTC (PeerJS) mit dem kostenlosen Vermittlungsserver von PeerJS, für den es keine Verfügbarkeitsgarantie gibt. Fällt er aus, läuft das Turnier am Rechner weiter. Eigene Server lassen sich in `config.js` eintragen.

## Veröffentlichen

Den Inhalt dieses Ordners in ein GitHub-Repository legen, dann unter *Settings → Pages* als Quelle *Deploy from a branch*, `main` und `/ (root)` wählen.

## Lokal starten und testen

```powershell
npx http-server -c-1 .
node --test
```

## Dateien

- `tournament.js`: Turnierregeln, Auslosung, Laden. `room.js`: was Handys dürfen und sehen.
- `net.js`: Verbindung und Wiederverbinden. `storage.js`: Speicher im Browser. `config.js`: Vermittlungsserver.
- `host.js`, `countdown.js`: Turnierseite. `player.js`: Handyansicht. `app.js`: Startseite und Einstieg.
- `vendor/`: Bootstrap 5.3.9, Bootstrap Icons 1.13.2, PeerJS 1.5.5, qrcode-generator 2.0.4 (alle MIT).
