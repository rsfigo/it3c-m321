# Spezifikation: Chat-Oberfläche

## 1. Technologie

Ich nehme schlichtes HTML, CSS und JS, ohne Framework. Die Seite braucht nur `fetch`,
`EventSource` und ein paar DOM-Befehle. Das kann ich Zeile für Zeile erklären.

nginx liefert die Dateien direkt aus, es gibt keinen eigenen `web-ui`-Container. nginx
ist sowieso der einzige offene Port und leitet `/messages` und `/stream` an den
chat-service weiter. Ein extra Container wäre nur ein Umweg.

Für `/stream` brauche ich `proxy_buffering off`, sonst puffert nginx die Live-Nachrichten.

## 2. Vertrag

Alle Pfade gelten an `http://localhost:8080`.

### GET /

Liefert `index.html`, `style.css` und `app.js`. `200`, sonst `404`.

Dazu kommt `test.html`, die Testseite für S5 und S6. Die Lehrperson öffnet sie unter
`localhost:8080/test.html` in Chrome.

### GET /messages?roomId=…

* Hinein: `roomId` (UUID).
* Heraus: `200` mit einer JSON-Liste der letzten 50 Nachrichten, älteste oben.
* Felder: `id`, `roomId`, `senderId`, `senderName`, `content`, `sentAt`.
* Fehler: `400` bei fehlender oder ungültiger `roomId`, `503` wenn die DB weg ist, `502`
  wenn der chat-service weg ist.

### POST /messages

* Hinein: JSON mit `roomId`, `senderId`, `senderName`, `content`. Alle Pflicht.
* Heraus: `202` mit `{ "id", "sentAt" }`. 202, weil die Nachricht angenommen, aber noch
  nicht gespeichert ist.
* Fehler: `400` bei leerem oder fehlendem Feld, `503` wenn RabbitMQ weg ist, `502` wenn
  der chat-service weg ist.

### GET /stream?roomId=…

* Hinein: `roomId` (UUID). `Last-Event-ID` kommt nur, wenn der Browser selbst
  automatisch neu verbindet. Öffnet meine Seite eine neue `EventSource`, fehlt der Header.
* Heraus: Ein Ereignis pro Nachricht, zwei Zeilen:

  ```
  id:<UUID>
  data:<Nachricht als JSON>
  ```

* Kennt der Server die `Last-Event-ID` nicht, kommt `event:gap`. Dann muss die Seite den
  Verlauf neu laden.
* Fehler: `400` bei ungültiger `roomId`.

### senderId

Die Seite erzeugt sie beim ersten Besuch mit `crypto.randomUUID()` und speichert sie im
`sessionStorage`. So hat jedes Fenster seine eigene `senderId`, und zwei Fenster im selben
Browser sind zwei Personen (S3). Der Name bleibt im `localStorage`. Man könnte die
`senderId` fälschen. Das löst erst ein Login mit Keycloak.

### Herkunft des Verlaufs (Backend-Änderung)

Der chat-service bekommt `GET /messages` und liest die letzten 50 Nachrichten mit einem
`SELECT` aus Postgres. Nötig, weil es heute keinen Lesepfad gibt. Am kleinsten, weil nginx
`/messages` schon an den chat-service schickt und kein neuer Dienst dazukommt. Der
batch-writer bleibt der einzige Schreiber. Den Ringpuffer nehme ich nicht, weil er nach
einem Neustart leer ist.

## 3. Bildschirme und Verhalten

```
+-----------------------------------------------+
| Name: [Anna     ]     Raum: [Allgemein  v]    |
| (Verbindung unterbrochen – verbinde neu …)    |
+-----------------------------------------------+
| Ben · 14:31                                   |
| Hallo                                         |
|                                 Anna · 14:32  |
|                                      Hoi Ben  |
+-----------------------------------------------+
| [Nachricht …                       ] [Senden] |
+-----------------------------------------------+
```

### S1 – Start

Frischer Clone: `git clone …`, `.env.example` nach `.env` kopieren,
`docker compose up -d --build`, dann `http://localhost:8080` öffnen.

### S2 – Name und Raum, Verlauf

Den Namen gibt man oben ein, er bleibt im `localStorage`. Den Raum wählt man aus einer
festen Liste in `app.js` (Name + UUID). Danach lädt die Seite den Verlauf und öffnet den
Stream.

Bei jeder Nachricht stehen Absender und Zeit, zum Beispiel `Ben · 14:32`. Die Zeit zeige
ich als Stunden und Minuten in der lokalen Zeit, berechnet aus `sentAt`.

### S3 – Zwei Fenster

Ich zeige nur an, was über den Stream kommt, auch die eigene Nachricht. Die `202` leert
nur das Eingabefeld. Eigene Nachrichten erkenne ich an der `senderId`, sie stehen rechts
und haben eine andere Farbe.

### S4 – Raumwechsel

Alte `EventSource` schliessen, Liste und gemerkte IDs leeren, Verlauf laden, neue
`EventSource` öffnen.

### S5 – Neustart chat-service

Bei `error` zeige ich «Verbindung unterbrochen – verbinde neu …». Während des Neustarts
antwortet nginx mit `502`, dann gibt `EventSource` auf. Darum schliesse ich sie und öffne
nach 3 Sekunden selbst eine neue, so lange, bis es klappt.

Bei jedem Verbinden (`open`), auch beim ersten, hole ich den Verlauf und ergänze die
fehlenden Nachrichten, sortiert nach `sentAt`. Nachrichten, deren `id` ich schon habe,
überspringe ich. Bei `gap` mache ich dasselbe. Bei `open` verschwindet der Hinweis.

### S6 – Fremder Text, langes Wort, leere Nachricht

* Text setze ich mit `textContent` ein, nie mit `innerHTML`.
* Lange Wörter bricht `overflow-wrap: anywhere` um.
* Ist `text.trim()` leer, sende ich nichts.

### S7 – chat-service gestoppt

Ich zeige «Senden fehlgeschlagen, bitte nochmals versuchen». Der Text bleibt im
Eingabefeld.

Ist der chat-service schon beim Laden des Verlaufs weg, zeige ich «Verlauf konnte nicht
geladen werden» und den Hinweis aus S5. Die Seite versucht es alle 3 Sekunden wieder.

### S8 – Stil, README, keine Geheimnisse

Code nach `CLAUDE.md`. Die README sagt, wie man startet. Passwörter nur in `.env`, im
Repo weder `.env` noch `node_modules`.

## 4. Extras

Keine.

## 5. Abnahmekriterien

| Szenario | Schritte | Erwartung |
|----------|----------|-----------|
| S1 | `git clone …`, `.env.example` nach `.env` kopieren, `docker compose up -d --build`, `docker compose ps`, `localhost:8080` öffnen | Nur das Gateway hat einen Port. Die Seite erscheint. |
| S2 | Name eingeben, Raum wählen, Seite neu laden | Höchstens 50 Nachrichten, älteste oben, jede mit Absender und Zeit (`14:32`). Der Name ist noch da. |
| S3 | Zwei Fenster im gleichen Raum, in einem senden | Nachricht in beiden innert 2 Sekunden, genau einmal, die eigene rechts. |
| S4 | Fenster A wechselt den Raum, ohne Neuladen. Fenster B sendet im alten Raum | In A erscheint nichts aus dem alten Raum. |
| S5 | Zwei Fenster offen, `docker compose restart chat-service`, dann in einem senden | Hinweis kommt und ist nach höchstens 10 s weg. Die Nachricht erscheint in beiden genau einmal. Nichts fehlt. |
| S6 | `<img src=x onerror=alert(1)>`, 2000-Zeichen-Wort, nur Leerzeichen senden | Text statt Popup. Wort bricht um. Leeres wird nicht gesendet. |
| S7 | `docker compose stop chat-service`, senden. Dann Seite neu laden | Fehlermeldung, Text bleibt im Feld. Nach dem Neuladen: «Verlauf konnte nicht geladen werden». |
| S8 | Code und README lesen, `git ls-files`, `git grep -i password` | Stil stimmt, README sagt, wie man startet. Keine `.env`, kein `node_modules`, keine echten Passwörter. |
