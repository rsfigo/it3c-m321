package ch.benedict.m321.chatservice.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.RabbitMQContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Prüft, dass GET /messages bei einer gestoppten Datenbank schnell mit 503 antwortet.
 *
 * Eine eigene Klasse mit eigenem Container, weil der Test die Datenbank stoppt.
 * In einer gemeinsamen Klasse wäre sie danach auch für alle anderen Tests weg.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
class DatabaseOutageIntegrationTest {

    private static final String ROOM_ID = "11111111-1111-1111-1111-111111111111";

    /** hikari.connection-timeout ist 3 s. Mit etwas Reserve muss die 503 nach 5 s da sein. */
    private static final Duration MAX_WAIT = Duration.ofSeconds(5);

    @Container
    @ServiceConnection
    static RabbitMQContainer rabbitMq = new RabbitMQContainer("rabbitmq:3.13-management");

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16")
            .withInitScript("message-table.sql");

    @Autowired
    private MockMvc mockMvc;

    /**
     * Zuerst klappt das Lesen (200). Dann wird die Datenbank gestoppt, und dieselbe
     * Anfrage muss 503 geben, und zwar innerhalb von 5 Sekunden, nicht erst nach 30.
     */
    @Test
    void answers503QuicklyWhenDatabaseIsDown() throws Exception {
        mockMvc.perform(get("/messages").param("roomId", ROOM_ID))
                .andExpect(status().isOk());

        postgres.stop();

        Instant before = Instant.now();
        mockMvc.perform(get("/messages").param("roomId", ROOM_ID))
                .andExpect(status().isServiceUnavailable());
        Instant after = Instant.now();

        Duration waited = Duration.between(before, after);
        boolean fastEnough = waited.compareTo(MAX_WAIT) < 0;
        assertTrue(fastEnough, "503 kam erst nach " + waited);
    }
}
