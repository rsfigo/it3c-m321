# M321 — Chat-App (Klasse IT3c)

Lernprojekt zum Modul **M321 Verteilte Systeme / Microservices**. Wir bauen gemeinsam eine
Chat-Anwendung aus mehreren Services, die über eine Message Queue miteinander reden und mit
docker-compose gestartet werden.

## Chat im Browser starten (aus einem frischen Clone)

Nötig sind nur **Git**, **Docker Desktop** und **Chrome**. Java, Maven und npm braucht es nicht:
gebaut wird alles in den Dockerfiles.

1. Klonen und in den Ordner wechseln:
   ```bash
   git clone https://github.com/rsfigo/it3c-m321.git
   cd it3c-m321
   ```
2. Die Umgebungsdatei aus den Beispielwerten anlegen:
   ```bash
   cp .env.example .env
   ```
   In PowerShell: `Copy-Item .env.example .env`
3. Alles bauen und starten (beim ersten Mal dauert das einige Minuten):
   ```bash
   docker compose up -d --build
   ```
4. Im Browser **http://localhost:8080** öffnen, einen Namen eingeben und einen Raum wählen.
   Zeigt die Seite in den ersten Sekunden «Verbindung unterbrochen – verbinde neu …»,
   startet der chat-service noch. Die Seite verbindet sich von selbst.
5. Die Tests für S5 und S6 laufen im Browser: **http://localhost:8080/test.html** öffnen.
   Beide Zeilen müssen grün sein.
6. Beenden mit `docker compose down` (der Verlauf bleibt erhalten, gelöscht wird er erst mit
   `docker compose down -v`).

Nur das `gateway` veröffentlicht einen Port (`8080`). Prüfen mit `docker compose ps`.
Spezifikation und Plan der Oberfläche: [`docs/spec-chat-oberflaeche.md`](docs/spec-chat-oberflaeche.md),
[`docs/plan-chat-oberflaeche.md`](docs/plan-chat-oberflaeche.md).

## Für Lernende: so startest du

1. Dieses Repository **forken** (Button «Fork» oben rechts).
2. Deinen Fork klonen:
   ```bash
   git clone https://github.com/<dein-benutzername>/it3c-m321.git
   cd it3c-m321
   ```
3. Voraussetzungen installieren: **Java 21**, **Maven**, **Docker Desktop**, **Git**.
4. Lokale Umgebungsdatei anlegen und die Werte anpassen:
   ```bash
   cp .env.example .env
   ```
5. Die Planung lesen (siehe unten) — erst verstehen, dann programmieren.

Alle Aufgaben werden in **deinem Fork** gelöst. Das Original-Repository bleibt die Referenz.

## Bauen, testen, starten

```bash
mvn test                         # alle Tests, RabbitMQ und PostgreSQL kommen per Testcontainers
docker compose up --build        # RabbitMQ, chat-service, PostgreSQL, batch-writer und gateway im Netz chat-net
```

Der `chat-service` veröffentlicht bewusst **keinen Port** auf den Host. Der einzige offene Port
des Gesamtsystems gehört dem `gateway` (http://localhost:8080).

## Was gebaut wird

| Baustein | Technologie | Aufgabe | Stand |
|---|---|---|---|
| chat-service | Spring Boot 3, Java 21 | Nimmt Nachrichten per `POST /messages` an, legt sie auf Queue und Fanout-Exchange. Jede Instanz liest ihre eigene Queue `chat.delivery.<UUID>` und liefert live per Server-Sent Events aus (`GET /stream?roomId=…`, Nachliefern mit `Last-Event-ID`). Liest den Verlauf eines Raums aus PostgreSQL (`GET /messages?roomId=…`, die letzten 50, älteste zuerst) | vorhanden |
| rabbitmq | RabbitMQ 3.13 | Message Queue zwischen den Services | vorhanden |
| batch-writer | Spring Boot 3, Java 21 | Einziger Schreiber in die Datenbank: holt Nachrichten stapelweise aus `chat.persist` | vorhanden |
| postgres | PostgreSQL 16 | Speichert den Chat-Verlauf in der Tabelle `message` | vorhanden |
| keycloak | Keycloak | Login (OIDC) | folgt |
| gateway | nginx | Einziger nach aussen offener Port (8080): liefert `web-ui/` aus und leitet `/messages` und `/stream` an den chat-service weiter | vorhanden |
| web-ui | HTML, CSS, JavaScript ohne Framework | Chat-Seite im Browser: Name, Raum, Verlauf, Senden, Live-Stream, Wiederverbinden. Tests unter `/test.html` | vorhanden |

Alles unterhalb des Gateways läuft in einem internen Docker-Netzwerk und ist von aussen nicht
erreichbar.

## Dokumente

- [`PLANUNG.md`](PLANUNG.md) — Auftrag, Stack, Architektur, Nachrichtenfluss, Queues, Datenmodell,
  Umsetzungsreihenfolge. Das ist die Grundlage für alles Weitere.
- [`docs/design/2026-08-28-chat-app-planung.html`](docs/design/2026-08-28-chat-app-planung.html)
  — grafische Fassung der Planung, lokal im Browser öffnen.
- [`docs/plan-chat-service.md`](docs/plan-chat-service.md) — Schritt-für-Schritt-Plan, nach dem
  der `chat-service` gebaut wurde. Jeder Schritt mit Test.
- [`CLAUDE.md`](CLAUDE.md) — Codestil-Regeln für dieses Projekt. Gelten auch für dich.
- [`docs/flipchart-chat-app.png`](docs/flipchart-chat-app.png) — das Flipchart aus der Lektion,
  von dem die Planung ausgeht.

## Codestil, kurz

Der Massstab ist: **kann eine lernende Person jede Zeile vorlesen und sagen, was sie tut?**

- Eine Anweisung pro Zeile, Zwischenresultate in benannte Variablen.
- `for`-Schleife statt Stream, `if` statt verschachteltem Ternary.
- Sprechende Namen in ganzen Wörtern.
- Über jeder Methode ein bis zwei Sätze: was sie tut und warum es sie gibt.
- Kommentare auf Deutsch, als Erklärung an eine Mitlernende.

Die vollständigen Regeln stehen in [`CLAUDE.md`](CLAUDE.md).
