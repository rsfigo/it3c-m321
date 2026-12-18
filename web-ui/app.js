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

// Unter diesen Schlüsseln merkt sich der Browser senderId und Namen (Spezifikation 2, senderId).
const SENDER_ID_KEY = "chat.senderId";
const NAME_KEY = "chat.name";

// Wer ich bin. Wird in start() gesetzt.
let senderId = null;

// Der Raum, der gerade angezeigt wird. Damit erkennt loadHistory veraltete Antworten.
let currentRoomId = null;

// Die ids aller angezeigten Nachrichten. Eine bekannte id wird nicht nochmals angezeigt.
const shownIds = new Set();

/**
 * Startet die Seite: senderId und Name laden, Räume eintragen, ersten Raum öffnen.
 */
function start() {
    senderId = loadSenderId();
    setupNameField();
    setupRoomSelect();
    const firstRoom = ROOMS[0];
    switchRoom(firstRoom.id);
}

/**
 * Holt die senderId aus dem localStorage. Beim allerersten Besuch gibt es noch
 * keine: dann wird eine neue erzeugt und gespeichert. So bleibt sie auch nach
 * einem Neuladen gleich, und die eigenen Nachrichten im Verlauf stehen weiter rechts.
 */
function loadSenderId() {
    let id = localStorage.getItem(SENDER_ID_KEY);
    if (id === null) {
        id = crypto.randomUUID();
        localStorage.setItem(SENDER_ID_KEY, id);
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
 * Wechselt in einen Raum: Liste und gemerkte ids leeren, dann den Verlauf laden.
 * Die Seite lädt dabei nicht neu (S4).
 */
function switchRoom(roomId) {
    currentRoomId = roomId;
    clearMessages();
    hideError();
    loadHistory(roomId);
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
 * Der Verlauf kommt schon sortiert, darum wird hier nur angehängt.
 */
function insertMessage(message) {
    if (shownIds.has(message.id)) {
        return;
    }
    shownIds.add(message.id);

    const element = createMessageElement(message);
    const messageList = document.getElementById("message-list");
    messageList.append(element);
    messageList.scrollTop = messageList.scrollHeight;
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
