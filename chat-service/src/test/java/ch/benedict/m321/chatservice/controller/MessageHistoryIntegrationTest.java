package ch.benedict.m321.chatservice.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Prüft GET /messages gegen eine echte PostgreSQL (Plan Schritt 2).
 *
 * Die Tabelle legt der Container beim Start mit message-table.sql an, weil der
 * batch-writer im Test nicht läuft. RabbitMQ braucht es trotzdem: Der chat-service
 * startet nur, wenn er seine Queues anlegen kann.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class MessageHistoryIntegrationTest {

    private static final UUID ROOM_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID OTHER_ROOM_ID = UUID.fromString("22222222-2222-2222-2222-222222222222");

    /** Ein fester Startzeitpunkt, damit die erwarteten Zeiten im Test lesbar sind. */
    private static final Instant START = Instant.parse("2026-12-18T10:00:00Z");

    @Container
    @ServiceConnection
    static RabbitMQContainer rabbitMq = new RabbitMQContainer("rabbitmq:3.13-management");

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16")
            .withInitScript("message-table.sql");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    /** Jeder Test beginnt mit einer leeren Tabelle, damit sich die Tests nicht stören. */
    @BeforeEach
    void emptyTable() {
        jdbcTemplate.update("DELETE FROM message");
    }

    /**
     * Der Kern von S2: Von 60 Nachrichten kommen genau die 50 neuesten zurück,
     * aber in aufsteigender Reihenfolge. Die erste ist also Nachricht 11, die
     * letzte Nachricht 60. Eine Nachricht aus einem anderen Raum fehlt.
     */
    @Test
    void returnsLatestFiftyOldestFirst() throws Exception {
        for (int i = 1; i <= 60; i++) {
            insertMessage(ROOM_ID, "Nachricht " + i, i);
        }
        insertMessage(OTHER_ROOM_ID, "Anderer Raum", 61);

        mockMvc.perform(get("/messages").param("roomId", ROOM_ID.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(50))
                .andExpect(jsonPath("$[0].content").value("Nachricht 11"))
                .andExpect(jsonPath("$[49].content").value("Nachricht 60"));
    }

    /** Jede Nachricht hat alle sechs Felder aus Spezifikation 2, mit den richtigen Werten. */
    @Test
    void returnsAllFields() throws Exception {
        UUID id = insertMessage(ROOM_ID, "Hallo", 1);

        mockMvc.perform(get("/messages").param("roomId", ROOM_ID.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(id.toString()))
                .andExpect(jsonPath("$[0].roomId").value(ROOM_ID.toString()))
                .andExpect(jsonPath("$[0].senderId").value("anna"))
                .andExpect(jsonPath("$[0].senderName").value("Anna"))
                .andExpect(jsonPath("$[0].content").value("Hallo"))
                .andExpect(jsonPath("$[0].sentAt").value("2026-12-18T10:00:01Z"));
    }

    /** Ein Raum ohne Nachrichten ist kein Fehler: 200 mit leerer Liste. */
    @Test
    void returnsEmptyListForEmptyRoom() throws Exception {
        mockMvc.perform(get("/messages").param("roomId", ROOM_ID.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    /** Ohne roomId weiss der Dienst nicht, welchen Verlauf er liefern soll: 400. */
    @Test
    void rejectsMissingRoomId() throws Exception {
        mockMvc.perform(get("/messages"))
                .andExpect(status().isBadRequest());
    }

    /** Eine roomId, die keine UUID ist, lehnt Spring schon beim Umwandeln ab: 400. */
    @Test
    void rejectsInvalidRoomId() throws Exception {
        mockMvc.perform(get("/messages").param("roomId", "abc"))
                .andExpect(status().isBadRequest());
    }

    /**
     * Schreibt eine Nachricht direkt in die Tabelle, so wie es der batch-writer tut.
     * Die Zeit ist START plus so viele Sekunden, wie "second" angibt. So ist die
     * Reihenfolge im Test eindeutig.
     */
    private UUID insertMessage(UUID roomId, String content, int second) {
        UUID id = UUID.randomUUID();
        Instant sentAt = START.plusSeconds(second);
        Timestamp sentAtTimestamp = Timestamp.from(sentAt);
        jdbcTemplate.update(
                "INSERT INTO message (id, room_id, sender_id, sender_name, content, sent_at) "
                        + "VALUES (?, ?, ?, ?, ?, ?)",
                id, roomId, "anna", "Anna", content, sentAtTimestamp);
        return id;
    }
}
