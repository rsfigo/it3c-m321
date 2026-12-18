# Chat-Oberfläche — Umsetzungsplan

**Ziel:** Eine schlichte Chat-Seite unter `localhost:8080`, ausgeliefert vom
nginx-Gateway. Man wählt Name und Raum, sieht den Verlauf, sendet, empfängt live und
verbindet nach einem Neustart des chat-service von selbst wieder.

**Spezifikation:** [`spec-chat-oberflaeche.md`](spec-chat-oberflaeche.md). Jeder Schritt nennt
den Abschnitt, den er umsetzt.

**Tech-Stack:** Neu: nginx als Gateway, HTML, CSS und JavaScript ohne Framework,
`JdbcTemplate` im chat-service. Bleibt: Java 21, Spring Boot, RabbitMQ, PostgreSQL,
JUnit 5 und Testcontainers.

## Globale Vorgaben

Gelten für **jeden** Schritt:

- Regeln aus [`CLAUDE.md`](../CLAUDE.md), auch im JavaScript: ein Ergebnis pro Zeile,
  keine verschachtelten Aufrufe, kurze Funktionen, Kommentare auf Deutsch.
- Nur das Gateway hat `ports:` (`8080:80`). Alle anderen Dienste bleiben im Netz `chat-net`.
- Text immer mit `textContent`, nie mit `innerHTML`.
- Gearbeitet wird auf dem Branch `chat-oberflaeche`. Pro Schritt ein Commit. Am Schluss
  wird `chat-oberflaeche` in `main` gemergt und gepusht, danach der Tag `bewertung-3`
  gesetzt und gepusht.
- Ablauf jedes Schritts: KI-Auftrag geben → Ergebnis lesen → Test laufen lassen → 2–3
  Fragen der KI zum Code beantworten → Commit → «Geprüft und korrigiert» ausfüllen.

## Abgrenzung

Nicht in diesem Plan: Keycloak und Login, Räume anlegen, Mitglieder einladen, React,
JavaFX-Client, mehrere Gateway-Instanzen. Die kleine Lücke beim Wiederverbinden (eine
Nachricht ist noch nicht in der DB, aber auch nicht mehr im Stream) ist mit dem zweiten
Verlaufs-Abruf nach 1 s geschlossen.

## Dateien

```
gateway/
├── Dockerfile                        # NEU: nginx, kopiert nginx.conf und web-ui/
└── nginx.conf                        # NEU: /, /messages, /stream
web-ui/
├── index.html                        # NEU: Seite, ruft start() auf
├── style.css                         # NEU
├── app.js                            # NEU: alle Funktionen der Seite
└── test.html                         # NEU: Tests S5 und S6
chat-service/
├── pom.xml                           # + spring-boot-starter-jdbc, postgresql
└── src/main/
    ├── resources/application.yml     # + Datenbank, hikari.connection-timeout
    └── java/…/chatservice/
        ├── controller/MessageController.java        # + GET /messages
        ├── controller/MessageExceptionHandler.java  # + DataAccessException → 503
        └── repository/MessageRepository.java        # NEU: SELECT der letzten 50
chat-service/src/test/java/…/chatservice/
├── MessageHistoryIntegrationTest.java  # NEU
└── DatabaseOutageIntegrationTest.java  # NEU: DB gestoppt → 503
docker-compose.yml                    # + gateway, chat-service mit Postgres
README.md                             # Start, Tests, Tabelle «Stand»
.env.example                          # nur Kommentar
```

---

## Schritt 1: Gateway und docker-compose

**Ziel:** Unter `http://localhost:8080` erscheint eine Platzhalter-Seite. `/messages` und
`/stream` kommen über 8080 beim chat-service an, auch nach einem Neustart des chat-service.

**Warum hier:** Alles läuft über das Gateway. Ohne Gateway erreicht der Browser weder die
Seite noch den chat-service.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und Abschnitt 1 und S1 von docs/spec-chat-oberflaeche.md. Lege einen Ordner
> gateway/ mit einem Dockerfile auf Basis von nginx und einer nginx.conf an. Lege einen Ordner
> web-ui/ mit einer Platzhalter-Seite index.html an («Gateway läuft»). Das Dockerfile kopiert
> nginx.conf und den Inhalt von web-ui/ ins Image. In der nginx.conf: / liefert die Dateien
> aus web-ui/ aus. /messages leitet an http://chat-service:8080 weiter. /stream leitet auch
> an http://chat-service:8080 weiter, mit proxy_buffering off und einem langen
> proxy_read_timeout, damit Server-Sent Events sofort ankommen und die Verbindung offen
> bleibt. Den Namen chat-service bei jeder Anfrage neu auflösen über den Docker-DNS
> (resolver 127.0.0.11), damit nginx nach einem Neustart des chat-service die neue IP
> findet. Trag in docker-compose.yml einen Dienst gateway ein mit context: . und
> dockerfile: gateway/Dockerfile, im Netz chat-net, mit depends_on chat-service. Nur dieser
> Dienst bekommt ports: "8080:80". Kommentiere jede Zeile der nginx.conf auf Deutsch. Ändere
> den chat-service nicht.

**Test:**

1. `docker compose up -d --build`, dann `docker compose ps`: Nur `gateway` zeigt einen Port.
2. `curl http://localhost:8080` zeigt die Platzhalter-Seite.
3. Terminal 1 zuerst öffnen:
   ```
   curl -N "http://localhost:8080/stream?roomId=11111111-1111-1111-1111-111111111111"
   ```
4. Terminal 2, danach senden:
   ```
   curl -i -X POST http://localhost:8080/messages -H "Content-Type: application/json" -d '{"roomId":"11111111-1111-1111-1111-111111111111","senderId":"anna","senderName":"Anna","content":"Hallo Gateway"}'
   ```
   Antwort `202`, in Terminal 1 erscheint sofort die `data:`-Zeile.
5. `docker compose restart chat-service`, dann Schritt 3 und 4 wiederholen: wieder `202` und
   eine `data:`-Zeile.

**Geprüft und korrigiert:**
Geprüft: Tests 1–5 grün (nur gateway mit 0.0.0.0:8080, Stream-Zeile nach 0,5 s, nach Neustart erst 502, dann 202). Zusatztest: alte IP mit Platzhalter-Container besetzt, chat-service bekam neue IP (.4 → .7), Gateway folgte. Fragen: resolver/Variable (sonst feste IP), location = (Abfrage zählt nicht), 502 kommt von nginx, solange Spring startet. Alles richtig beantwortet; Hinweis: normaler restart behält oft die IP.
Korrigiert: nginx.conf liegt im Image als conf.d/default.conf (nur server-Block). Kommentare in docker-compose.yml zum web-gateway nachgeführt.

---

## Schritt 2: Verlauf-Endpunkt im chat-service

**Ziel:** `GET /messages?roomId=…` liefert die letzten 50 Nachrichten eines Raums, älteste
oben. Ist die DB weg, kommt nach wenigen Sekunden `503`.

**Warum hier:** Die Seite braucht den Verlauf schon in Schritt 3. Den Endpunkt kann ich
vorher allein mit `curl` prüfen.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md die Abschnitte «GET /messages» und
> «Herkunft des Verlaufs». Ergänze im chat-service einen Endpunkt GET /messages?roomId=…,
> der die letzten 50 Nachrichten des Raums liefert, älteste oben, mit den Feldern id,
> roomId, senderId, senderName, content, sentAt. Lies mit JdbcTemplate und diesem SQL:
> SELECT * FROM (SELECT id, room_id, sender_id, sender_name, content, sent_at FROM message
> WHERE room_id = ? ORDER BY sent_at DESC, id DESC LIMIT 50) AS latest ORDER BY sent_at, id.
> Kein JPA. Nimm im pom.xml spring-boot-starter-jdbc und postgresql dazu, für die Tests
> org.testcontainers:postgresql. Die Datenbank-Einstellungen in application.yml wie beim
> batch-writer, mit hikari.connection-timeout 3000, damit die 503 schnell kommt. Der
> chat-service bekommt kein schema.sql und legt keine Tabelle an, er liest nur. Ergänze im
> MessageExceptionHandler einen Handler für DataAccessException, der 503 gibt, gleich wie
> bei AmqpException. Trag in docker-compose.yml beim chat-service POSTGRES_HOST: postgres,
> POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD und depends_on postgres mit condition:
> service_healthy ein. Schreib einen Integrationstest mit Testcontainers-Postgres. Der Test
> legt die Tabelle selbst an, mit derselben Struktur wie batch-writer/src/main/resources/
> schema.sql. Er prüft: 60 Nachrichten eingefügt, genau 50 zurück, älteste oben, alle Felder
> da. Fehlende und ungültige roomId geben 400. Der Test mit gestoppter DB kommt in eine
> eigene Testklasse, weil der Container danach für andere Tests weg ist.

**Test:**

1. `mvn clean test` im chat-service ist grün, auch der neue Test mit gestoppter DB (`503`).
2. `docker compose up -d --build`, eine Nachricht wie in Schritt 1 senden, kurz warten, dann:
   ```
   curl -i "http://localhost:8080/messages?roomId=11111111-1111-1111-1111-111111111111"
   ```
   Antwort `200`, die Nachricht steht als letzte in der Liste.
3. `curl -i "http://localhost:8080/messages?roomId=abc"` gibt `400`.
4. `docker compose stop postgres`, dann Befehl aus 2 nochmals: `503` nach höchstens 5 s.
   Danach `docker compose start postgres`.

**Geprüft und korrigiert:**
Geprüft: mvn clean test im Maven-Container 32/32 grün (6 neu). Im Stack: 200 mit allen Feldern, neue Nachricht zuletzt; roomId=abc und ohne roomId 400; postgres gestoppt 503 nach 3,0 s, danach wieder 200. Zusatz: DB schon beim ersten Aufruf weg gibt auch 503. Fragen: warum Nachricht 11 (50 neueste, dann umgedreht), 400 macht Spring beim Umwandeln vor der Methode, erster Aufruf baut den Hikari-Pool auf. Alles richtig beantwortet.
Korrigiert: Antwort benutzt das bestehende record ChatMessage statt eines neuen DTO. Die Testtabelle legt der Container mit message-table.sql (withInitScript) an.

---

## Schritt 3: Seite mit Name, Raum und Verlauf

**Ziel:** Die Seite zeigt Namensfeld, Raum-Dropdown und den Verlauf des gewählten Raums,
jede Nachricht mit Absender und Zeit. Senden, Stream und Wiederverbinden kommen später.

**Warum hier:** Gateway und `GET /messages` gibt es jetzt. Senden und Stream bauen auf der
Anzeige auf.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md Abschnitt 3 bis und mit S2, S4 und S6.
> Halte die Regeln aus CLAUDE.md ein, auch im JavaScript: ein Ergebnis pro Zeile, keine
> verschachtelten Aufrufe, kurze Funktionen, Kommentare auf Deutsch. Ersetze den Platzhalter
> in web-ui/ durch drei Dateien: index.html mit Namensfeld, Raum-Dropdown, Nachrichtenliste
> und Eingabefeld (Senden noch ohne Funktion), style.css und app.js, ohne Framework.
> Beim Laden: senderId aus localStorage holen, sonst mit crypto.randomUUID() erzeugen und
> speichern. Den Namen aus localStorage ins Namensfeld setzen und bei jeder Änderung
> speichern. Die Räume als feste Liste in app.js mit Name und UUID, der erste Raum hat die
> UUID 11111111-1111-1111-1111-111111111111. Den ersten Raum wählen und den Verlauf mit
> GET /messages?roomId=… laden. Jede Nachricht als div mit einer Zeile «Name · Zeit» und
> einer Zeile mit dem Inhalt. Text immer mit textContent setzen, nie mit innerHTML. Die
> Zeit aus sentAt als Stunden und Minuten (14:32) in lokaler Zeit. Eigene Nachrichten
> (senderId gleich der eigenen) bekommen die Klasse own, stehen rechts und haben eine
> andere Farbe. Lange Wörter mit overflow-wrap: anywhere umbrechen. Jede angezeigte
> Nachricht kommt mit ihrer id in ein Set, eine bekannte id wird übersprungen. Beim
> Raumwechsel Liste und Set leeren, dann den neuen Verlauf laden. Nach dem fetch prüfen, ob
> der Raum noch der aktuelle ist, sonst die Antwort verwerfen. Schlägt das Laden fehl, zeige
> «Verlauf konnte nicht geladen werden». Kein erneuter Versuch, das kommt in Schritt 5.

**Test:**

1. `docker compose up -d --build`, `localhost:8080` öffnen: Die `curl`-Nachrichten aus
   Schritt 1 und 2 stehen im ersten Raum, älteste oben, jede mit Name und Zeit (`14:32`).
2. Namen eingeben, Seite neu laden: Der Name ist noch da.
3. Raum wechseln: Nur der Verlauf des neuen Raums steht da. Schnell mehrmals hin und her
   wechseln: Am Ende steht nur der Verlauf des gewählten Raums.
4. XSS: per `curl` wie in Schritt 1 eine Nachricht mit
   `"content":"<img src=x onerror=alert(1)>"` senden, Seite neu laden: Der Text ist
   sichtbar, kein Popup.
5. Langes Wort: per `curl` 2000 Zeichen ohne Leerzeichen senden, Seite neu laden: Das Wort
   bricht am Rand um.
6. `docker compose stop chat-service`, Seite neu laden: «Verlauf konnte nicht geladen
   werden». Danach `docker compose start chat-service`.

**Geprüft und korrigiert:**
Geprüft: Tests 1–6 im Browser grün (älteste oben mit Name · Zeit, Name bleibt nach Neuladen, schnelle Raumwechsel ohne gemischte Liste, XSS als Text mit 0 img-Elementen, 2000 Zeichen brechen um, Fehlermeldung bei gestopptem chat-service). Eigene Nachricht rechts und blau. Fragen: Wettlauf beim Raumwechsel, warum das Set geleert wird, warum die Zeitgrenze in nginx und nicht im Browser. Alles richtig beantwortet.
Korrigiert: Bei gestopptem chat-service kam die 502 erst nach 24 s (Docker-DNS fragt draussen nach). nginx.conf: resolver_timeout 2s, proxy_connect_timeout 3s, ipv6=off; jetzt 502 nach 2 s, Neustart weiter geprüft. app.js legt schon jetzt nur Funktionen an, start() in index.html (vorgezogen aus Schritt 6).

---

## Schritt 4: Senden und Live-Stream

**Ziel:** Man kann senden, und neue Nachrichten erscheinen live in allen Fenstern des
Raums, jede genau einmal. Der Raumwechsel wechselt auch den Stream.

**Warum hier:** Die Anzeige und das `Set` aus Schritt 3 gibt es jetzt. Senden und Stream
setzen darauf auf. Das Wiederverbinden kommt erst in Schritt 5.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md die Abschnitte «POST /messages»,
> «GET /stream», S3, S4, S6 und S7. Halte die Regeln aus CLAUDE.md ein, auch im
> JavaScript. Ergänze web-ui/app.js:
> Senden: Das Eingabefeld steht in einem form, Enter und der Button lösen submit aus. Im
> submit-Handler zuerst event.preventDefault(), damit die Seite nicht neu lädt. Ist der
> Name leer, nichts senden und «Bitte zuerst einen Namen eingeben» zeigen. Ist
> text.trim() leer, nichts senden. Sonst den Button sperren, POST /messages mit roomId,
> senderId, senderName und content. Bei 202 das Eingabefeld leeren, die Nachricht aber
> nicht anzeigen, sie kommt über den Stream. Bei jedem anderen Status oder ohne Antwort
> «Senden fehlgeschlagen, bitte nochmals versuchen» zeigen, der Text bleibt im Feld. Am
> Ende den Button wieder freigeben.
> Stream: Die EventSource auf /stream?roomId=… öffnen, bevor der Verlauf geladen wird.
> Beim message-Ereignis die Nachricht mit JSON.parse lesen und einfügen.
> Einfügen: Verlauf und Stream benutzen dieselbe Funktion zum Einfügen. Sie prüft das Set
> (bekannte id überspringen, neue id hinein) und sortiert die Nachricht nach sentAt ein,
> nicht einfach anhängen. Danach nach unten scrollen.
> Raumwechsel: Die alte EventSource mit close() schliessen, Liste und Set leeren, für den
> neuen Raum eine neue EventSource öffnen, dann den Verlauf laden.

**Test:**

1. **S3:** Zwei Fenster im gleichen Raum, in Fenster A senden: Die Nachricht erscheint in
   beiden innert 2 Sekunden, genau einmal, in A rechts.
2. Mit Enter senden: Die Seite lädt nicht neu. Schnell doppelt klicken: Die Nachricht
   kommt nur einmal.
3. Ohne Namen senden: Hinweis, nichts gesendet. Nur Leerzeichen senden: nichts gesendet.
4. **S4:** Fenster A wechselt den Raum, ohne Neuladen. Fenster B sendet im alten Raum: In A
   erscheint nichts.
5. **S7:** `docker compose stop chat-service`, Text eingeben, senden: Fehlermeldung, der
   Text steht noch im Feld. Danach `docker compose start chat-service`.

**Geprüft und korrigiert:**
Geprüft: Tests 1–5 im Browser grün (S3 nach 0,3 s in beiden Fenstern genau einmal, Enter ohne Neuladen, Doppelklick sendet einmal, ohne Namen und nur Leerzeichen nichts gesendet, S4 ohne fremde Nachrichten, S7 Fehlermeldung nach 2 s und Text bleibt). Fragen: warum nur der Stream anzeigt, wann findFirstNewer davor einfügt, wozu die Sperr-Prüfung in onSubmit. Alles richtig beantwortet.
Korrigiert: Zwei Fenster im selben Chrome teilten über localStorage dieselbe senderId, jede Nachricht stand in beiden rechts. senderId jetzt im sessionStorage (pro Fenster), Name bleibt im localStorage. Geprüft: A rechts, B links, nach Neuladen gleiche senderId.

---

## Schritt 5: Wiederverbinden

**Ziel:** Nach einem Neustart des chat-service verbindet sich die Seite von selbst wieder.
Der Hinweis ist nach höchstens 10 s weg, nichts fehlt und nichts steht doppelt.

**Warum hier:** Senden und Stream laufen jetzt. Erst jetzt gibt es eine Verbindung, die
abbrechen kann.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md die Abschnitte «GET /stream», S5 und
> S7. Halte die Regeln aus CLAUDE.md ein, auch im JavaScript. Ergänze web-ui/app.js:
> Bei error: den Hinweis «Verbindung unterbrochen – verbinde neu …» zeigen, die EventSource
> mit close() schliessen und einen Timer starten, der nach 3 Sekunden eine neue
> EventSource für den aktuellen Raum öffnet. Die Timer-ID steht in einer Variablen. Läuft
> schon ein Timer, macht error nichts weiter. Läuft der Timer ab, wird die Variable wieder
> auf leer gesetzt, damit ein späterer error wieder einen Timer startet.
> Beim Raumwechsel einen laufenden Timer mit clearTimeout stoppen und die Variable leeren.
> Bei open: den Hinweis ausblenden, den Verlauf laden und mit der bestehenden
> Einfüge-Funktion einfügen. Klappt das Laden, die Meldung «Verlauf konnte nicht geladen
> werden» ausblenden. Den Verlauf lädt nur noch open. Raumwechsel und Seitenstart öffnen
> nur die EventSource. Die Prüfung «Raum noch aktuell?» nach dem fetch bleibt.
> Auf das Ereignis gap mit addEventListener("gap", …) hören und dann den Verlauf genauso
> laden und einfügen wie bei open.
> Jedes Nachrichten-div bekommt die id der Nachricht als data-id.

**Test:**

1. Zwei Fenster im gleichen Raum, `docker compose restart chat-service`: Der Hinweis
   erscheint in beiden und ist nach höchstens 10 s weg.
2. Nichts fehlt: Nochmals `docker compose restart chat-service`. Warten, bis
   `docker compose ps` den chat-service wieder als laufend zeigt, dann sofort per `curl`
   wie in Schritt 1 senden, bevor die Seite nach 3 s neu verbindet. Nach dem Verbinden
   steht die Nachricht in beiden Fenstern.
3. Nach dem zweiten Neustart in Fenster A senden: Die Nachricht erscheint in beiden genau
   einmal.
4. Nichts doppelt: In beiden Fenstern in der Browser-Konsole:
   ```js
   const divs = document.querySelectorAll("[data-id]");
   const ids = new Set();
   for (const div of divs) { ids.add(div.dataset.id); }
   console.log(divs.length, ids.size);
   ```
   Beide Zahlen sind gleich.
5. Raumwechsel während der 3 Sekunden: Es entsteht nur eine Verbindung, im Netzwerk-Tab
   der Entwicklerwerkzeuge ist nur ein offener `/stream` zu sehen.

**Geprüft und korrigiert:**
Geprüft: Hinweis nach Neustart in beiden Fenstern sichtbar, nach 6 s weg; nach dem Neustart gesendet in beiden genau einmal; data-id-Vergleich 17 = 17; Raumwechsel während der 3 s stoppt den alten Timer und verbindet in den neuen Raum. Fragen: reconnectTimer zurücksetzen (sonst hängt die Seite schon nach einem langen Neustart), zweiter Abruf nach 1 s und Set, warum der Verlauf nur bei open lädt. Alles richtig beantwortet.
Korrigiert: Test 2 schlug fehl: Nachricht kurz vor dem Neuverbinden fehlte, weil der batch-writer erst nach dem Verlaufs-Abruf schrieb (die Lücke aus der Abgrenzung). handleOpen holt den Verlauf jetzt nach 1 s ein zweites Mal, danach grün. Ausserdem fehlte bei gestopptem chat-service nach dem Neuladen «Verlauf konnte nicht geladen werden» (S7), weil nie ein open kam: neue Variable historyLoaded, error zeigt die Meldung, solange kein Verlauf geladen ist.

---

## Schritt 6: Tests für S5 und S6

**Ziel:** Unter `localhost:8080/test.html` laufen zwei Tests in Chrome und zeigen grün
oder rot: S6 (fremder Text erscheint als Text) und S5 (nach dem Wiederverbinden nichts
doppelt).

**Warum hier:** Erst jetzt gibt es alle Funktionen, die die Tests aufrufen. Die Tests
laufen im Browser, weil die Lehrperson nur Docker und Chrome hat, kein npm und kein Java.
Eine Testseite braucht keinen zusätzlichen Container und kein npm, und sie prüft im
echten DOM, genau dort, wo `textContent` wirkt.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md S5 und S6. Halte die Regeln aus
> CLAUDE.md ein, auch im JavaScript. Baue app.js so um, dass sie beim Laden nur Funktionen
> anlegt. Gestartet wird die App mit start() am Ende von index.html. Der Test ruft diese
> Funktionen direkt auf: createMessageElement(message), insertMessage(message) und
> handleOpen(). handleOpen gibt das Promise zurück, damit der Test darauf warten kann.
> Lege web-ui/test.html an. Sie lädt app.js, ruft start() nicht auf und enthält dieselben
> Elemente mit denselben IDs wie index.html (Liste, Hinweis, Fehlermeldung). Jeder Test
> zeigt grün oder rot und einen Satz, was geprüft wurde.
> Test S6: createMessageElement mit content «<img src=x onerror=alert(1)>» aufrufen.
> Prüfen, dass element.querySelector("img") null ist und dass das Inhalts-div genau
> diesen Text enthält.
> Test S5: den aktuellen Raum setzen. fetch durch eine Fake-Funktion ersetzen, die
> Nachricht 1, 2 und 3 liefert. Mit insertMessage Nachricht 1 und 2 einfügen, dann
> await handleOpen(), dann Nachricht 3 nochmals mit insertMessage einfügen wie über den
> Stream. Prüfen: genau 3 divs, Reihenfolge 1, 2, 3, jede data-id nur einmal. Am Ende das
> echte fetch wieder einsetzen.

**Test:**

1. `docker compose up -d --build`, `localhost:8080/test.html` in Chrome öffnen: beide
   Tests grün, kein Popup.
2. Gegenprobe S6: In `createMessageElement` kurz `textContent` durch `innerHTML` ersetzen:
   Test S6 wird rot. Danach zurück.
3. Gegenprobe S5: In `insertMessage` kurz die Prüfung im `Set` auskommentieren: Test S5
   wird rot. Danach zurück.
4. `localhost:8080` funktioniert weiter wie nach Schritt 5.

**Geprüft und korrigiert:**
Geprüft: test.html zeigt S6 und S5 grün. Gegenprobe S6 mit innerHTML: rot, alert(1) löste wirklich aus (1×). Gegenprobe S5 ohne Set-Prüfung: rot. Chat-Seite läuft weiter. Fragen: finally beim Zurücksetzen von fetch, Nachricht 3 doppelt = Verlauf und neuer Stream beim Wiederverbinden, warum ein echter Browser nötig ist. Alles richtig beantwortet.
Korrigiert: app.js musste nicht umgebaut werden (seit Schritt 3 nur Funktionen). Der Test nimmt den Raum 00000000-…, weil handleOpen nach 1 s den Verlauf nochmals mit dem echten fetch holt; für diesen Raum kommt eine leere Liste.

---

## Schritt 7: README und .env.example

**Ziel:** Die Lehrperson startet aus einem frischen Clone ohne Hilfe und findet die Tests.

**Warum hier:** Zuletzt, weil erst jetzt feststeht, was gebaut wurde und wie man es startet.

**KI-Auftrag im Wortlaut:**

> Lies CLAUDE.md und in docs/spec-chat-oberflaeche.md S1 und S8. Ergänze die README: Start
> aus einem frischen Clone (git clone, .env.example nach .env kopieren, docker compose up
> -d --build, localhost:8080 öffnen) und dass die Tests unter localhost:8080/test.html
> laufen. Ergänze in der Tabelle «Stand» die Zeilen gateway und web-ui und führe den
> chat-service nach (GET /messages). Ergänze in .env.example den Kommentar zu den
> Postgres-Variablen: auch der chat-service meldet sich damit an. Keine neuen Variablen.
> Ändere sonst keinen Code.

**Test:**

1. **S1:** Frischer Clone in einen neuen Ordner, nur nach der README vorgehen: Die Seite
   erscheint unter `localhost:8080`, `test.html` ist grün.
2. **S8:** `git ls-files` zeigt weder `.env` noch `node_modules`.
   `git ls-files .env.example` zeigt die Datei. `git grep -i password` findet nur
   Beispielwerte.

**Geprüft und korrigiert:**
Geprüft: S1 aus frischem Clone in leerem Ordner mit leerer DB nur nach README: nur gateway mit 0.0.0.0:8080, Seite und test.html laufen, beide Tests grün, erste Nachricht klappt. S8: git ls-files ohne .env und node_modules, .env.example vorhanden, git grep password nur Beispielwerte. Fragen: mehrstufiges Dockerfile baut ohne Java auf dem Host, warum mvn test im Build fehlt (-DskipTests, kein Docker im Build). Alles richtig beantwortet.
Korrigiert: README-Sätze «Gateway folgt / später» nachgeführt, mvn-test-Kommentar nennt jetzt auch PostgreSQL.
