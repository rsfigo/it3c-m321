// Die ganze Logik der Chat-Seite (Spezifikation 3).
// Diese Datei legt nur Konstanten, Variablen und Funktionen an. Gestartet wird
// die Seite mit start() am Ende von index.html.

// Die feste Liste der Räume (S2). Räume anlegen gehört nicht zur Aufgabe.
// Der erste Raum hat dieselbe UUID wie die curl-Beispiele im Plan.
const ROOMS = [
    { name: "Allgemein", id: "11111111-1111-1111-1111-111111111111" },
    { name: "Technik", id: "22222222-2222-2222-2222-222222222222" },
    { name: "Pause", id: "33333333-3333-3333-3333-333333333333" },
];

// Unter diesen Schlüsseln merkt sich der Browser senderId (im sessionStorage) und
// Namen (im localStorage), siehe Spezifikation 2, senderId.
const SENDER_ID_KEY = "chat.senderId";
const NAME_KEY = "chat.name";

// Wer ich bin. Wird in start() gesetzt.
let senderId = null;

// Der Raum, der gerade angezeigt wird. Damit erkennt loadHistory veraltete Antworten.
let currentRoomId = null;

// Die ids aller angezeigten Nachrichten. Eine bekannte id wird nicht nochmals angezeigt.
const shownIds = new Set();

// Die offene Live-Verbindung zum aktuellen Raum (GET /stream). null, solange keine offen ist.
let eventSource = null;

/**
 * Startet die Seite: senderId und Name laden, Räume und Senden einrichten, ersten Raum öffnen.
 */
function start() {
    senderId = loadSenderId();
    setupNameField();
    setupRoomSelect();
    setupSendForm();
    const firstRoom = ROOMS[0];
    switchRoom(firstRoom.id);
}

/**
 * Holt die senderId aus dem sessionStorage. Im ersten Aufruf eines Fensters gibt
 * es noch keine: dann wird eine neue erzeugt und gespeichert.
 *
 * sessionStorage statt localStorage: Er gilt pro Fenster (Tab). Zwei Fenster im
 * selben Browser sind so zwei verschiedene Personen, und jedes zeigt nur seine
 * eigenen Nachrichten rechts (S3). Beim Neuladen desselben Fensters bleibt die
 * senderId erhalten, die eigenen Nachrichten im Verlauf stehen weiter rechts.
 */
function loadSenderId() {
    let id = sessionStorage.getItem(SENDER_ID_KEY);
    if (id === null) {
        id = crypto.randomUUID();
        sessionStorage.setItem(SENDER_ID_KEY, id);
    }
    return id;
}

/**
 * Setzt den gespeicherten Namen ins Namensfeld und speichert jede Änderung,
 * damit der Name nach einem Neuladen noch da ist (S2).
 */
function setupNameField() {
    const nameInput = document.getElementById("name-input");
    const savedName = localStorage.getItem(NAME_KEY);
    if (savedName !== null) {
        nameInput.value = savedName;
    }
    nameInput.addEventListener("input", saveName);
}

/**
 * Speichert den Namen bei jedem Tastendruck im Namensfeld.
 */
function saveName(event) {
    const name = event.target.value;
    localStorage.setItem(NAME_KEY, name);
}

/**
 * Trägt die Räume aus der festen Liste ins Dropdown ein und reagiert auf einen Wechsel.
 */
function setupRoomSelect() {
    const roomSelect = document.getElementById("room-select");
    for (const room of ROOMS) {
        const option = document.createElement("option");
        option.value = room.id;
        option.textContent = room.name;
        roomSelect.append(option);
    }
    roomSelect.addEventListener("change", onRoomChange);
}

/**
 * Wird aufgerufen, wenn im Dropdown ein anderer Raum gewählt wird (S4).
 */
function onRoomChange(event) {
    const roomId = event.target.value;
    switchRoom(roomId);
}

/**
 * Wechselt in einen Raum, ohne die Seite neu zu laden (S4).
 *
 * Zuerst wird die Live-Verbindung des alten Raums geschlossen, sonst kämen dessen
 * Nachrichten weiter in die neue Liste. Der Stream wird vor dem Verlauf geöffnet:
 * Eine Nachricht, die dazwischen ankommt, steht dann in beiden, und das Set
 * verhindert, dass sie doppelt erscheint.
 */
function switchRoom(roomId) {
    currentRoomId = roomId;
    closeStream();
    clearMessages();
    hideError();
    openStream(roomId);
    loadHistory(roomId);
}

/**
 * Öffnet die Live-Verbindung GET /stream?roomId=… für einen Raum.
 * Jede neue Nachricht des Raums kommt als Ereignis "message" an.
 */
function openStream(roomId) {
    const url = "/stream?roomId=" + encodeURIComponent(roomId);
    eventSource = new EventSource(url);
    eventSource.addEventListener("message", onStreamMessage);
}

/**
 * Schliesst die Live-Verbindung, falls eine offen ist. Danach kommen von ihr
 * keine Ereignisse mehr.
 */
function closeStream() {
    if (eventSource === null) {
        return;
    }
    eventSource.close();
    eventSource = null;
}

/**
 * Eine Nachricht kam über den Stream. In event.data steht sie als JSON,
 * dieselben Felder wie im Verlauf.
 */
function onStreamMessage(event) {
    const message = JSON.parse(event.data);
    insertMessage(message);
}

/**
 * Leert die Nachrichtenliste und vergisst alle ids. Sonst würde eine Nachricht,
 * die man im alten Raum gesehen hat, im neuen Raum übersprungen.
 */
function clearMessages() {
    const messageList = document.getElementById("message-list");
    messageList.replaceChildren();
    shownIds.clear();
}

/**
 * Lädt den Verlauf eines Raums und zeigt ihn an.
 *
 * Während fetch wartet, kann man schon in einen anderen Raum gewechselt haben.
 * Darum wird die Antwort nur angezeigt, wenn roomId noch der aktuelle Raum ist.
 * Sonst stünde der Verlauf des alten Raums im neuen.
 */
async function loadHistory(roomId) {
    let messages;
    try {
        messages = await fetchHistory(roomId);
    } catch (error) {
        console.warn("History not loaded", error);
        if (roomId === currentRoomId) {
            showError("Verlauf konnte nicht geladen werden");
        }
        return;
    }

    if (roomId !== currentRoomId) {
        return;
    }
    for (const message of messages) {
        insertMessage(message);
    }
}

/**
 * Fragt GET /messages?roomId=… und gibt die Liste der Nachrichten zurück,
 * älteste zuerst. Bei einer Antwort, die nicht 200 ist, wirft sie einen Fehler,
 * damit loadHistory beide Fälle (kein Netz, falscher Status) gleich behandelt.
 */
async function fetchHistory(roomId) {
    const url = "/messages?roomId=" + encodeURIComponent(roomId);
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error("Unexpected status " + response.status);
    }
    const messages = await response.json();
    return messages;
}

/**
 * Zeigt eine Nachricht an, aber nur, wenn ihre id noch nicht angezeigt wird.
 *
 * Verlauf und Stream benutzen beide diese Funktion. Weil eine Stream-Nachricht
 * vor dem Verlauf ankommen kann, wird nicht einfach angehängt, sondern nach
 * sentAt einsortiert: vor die erste Nachricht, die neuer ist.
 */
function insertMessage(message) {
    if (shownIds.has(message.id)) {
        return;
    }
    shownIds.add(message.id);

    const element = createMessageElement(message);
    const messageList = document.getElementById("message-list");
    const newerElement = findFirstNewer(messageList, message.sentAt);
    if (newerElement === null) {
        messageList.append(element);
    } else {
        messageList.insertBefore(element, newerElement);
    }
    messageList.scrollTop = messageList.scrollHeight;
}

/**
 * Sucht in der Liste die erste Nachricht, die später gesendet wurde als sentAt.
 * Gibt null zurück, wenn es keine gibt. Dann gehört die neue Nachricht ans Ende.
 */
function findFirstNewer(messageList, sentAt) {
    const time = Date.parse(sentAt);
    for (const element of messageList.children) {
        const elementTime = Date.parse(element.dataset.sentAt);
        if (elementTime > time) {
            return element;
        }
    }
    return null;
}

/**
 * Baut das div einer Nachricht: oben «Name · Zeit», darunter der Inhalt.
 *
 * Aller Text wird mit textContent gesetzt, nie mit innerHTML. So zeigt der
 * Browser <img src=x onerror=alert(1)> als Text an und führt nichts aus (S6).
 */
function createMessageElement(message) {
    const element = document.createElement("div");
    element.className = "message";
    // Die Zeit merkt sich das div selbst, damit findFirstNewer einsortieren kann.
    element.dataset.sentAt = message.sentAt;
    if (message.senderId === senderId) {
        element.classList.add("own");
    }

    const header = document.createElement("div");
    header.className = "message-header";
    const time = formatTime(message.sentAt);
    header.textContent = message.senderName + " · " + time;

    const content = document.createElement("div");
    content.className = "message-content";
    content.textContent = message.content;

    element.append(header, content);
    return element;
}

/**
 * Macht aus sentAt (zum Beispiel "2026-12-18T13:32:05Z") Stunden und Minuten
 * in der lokalen Zeit des Browsers, zum Beispiel "14:32".
 */
function formatTime(sentAt) {
    const date = new Date(sentAt);
    const time = date.toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" });
    return time;
}

/**
 * Verbindet das Formular unten mit onSubmit. Enter im Eingabefeld und ein Klick
 * auf «Senden» lösen beide dasselbe Ereignis "submit" aus.
 */
function setupSendForm() {
    const sendForm = document.getElementById("send-form");
    sendForm.addEventListener("submit", onSubmit);
}

/**
 * Sendet den Text aus dem Eingabefeld (S3, S6, S7).
 *
 * Die Nachricht wird hier nicht angezeigt. Sie kommt wie jede andere über den
 * Stream zurück und erscheint so genau einmal, in allen Fenstern gleich.
 * Der Knopf ist gesperrt, bis die Antwort da ist: Ein Doppelklick sendet nur einmal.
 */
async function onSubmit(event) {
    event.preventDefault();

    const sendButton = document.getElementById("send-button");
    if (sendButton.disabled) {
        return;
    }

    const nameInput = document.getElementById("name-input");
    const name = nameInput.value.trim();
    if (name === "") {
        showError("Bitte zuerst einen Namen eingeben");
        return;
    }

    const messageInput = document.getElementById("message-input");
    const text = messageInput.value;
    if (text.trim() === "") {
        return;
    }

    sendButton.disabled = true;
    const accepted = await sendMessage(name, text);
    if (accepted) {
        messageInput.value = "";
        hideError();
    } else {
        showError("Senden fehlgeschlagen, bitte nochmals versuchen");
    }
    sendButton.disabled = false;
}

/**
 * Schickt POST /messages und gibt true zurück, wenn der chat-service mit 202
 * geantwortet hat. Jeder andere Status (400, 502, 503) und ein Netzfehler
 * geben false. Dann bleibt der Text im Eingabefeld stehen (S7).
 */
async function sendMessage(senderName, content) {
    const body = {
        roomId: currentRoomId,
        senderId: senderId,
        senderName: senderName,
        content: content,
    };
    const json = JSON.stringify(body);
    const request = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: json,
    };

    try {
        const response = await fetch("/messages", request);
        return response.status === 202;
    } catch (error) {
        console.warn("Message not sent", error);
        return false;
    }
}

/**
 * Zeigt eine Fehlermeldung oben unter der Leiste an.
 */
function showError(text) {
    const errorMessage = document.getElementById("error-message");
    errorMessage.textContent = text;
    errorMessage.hidden = false;
}

/**
 * Versteckt die Fehlermeldung wieder.
 */
function hideError() {
    const errorMessage = document.getElementById("error-message");
    errorMessage.hidden = true;
}
