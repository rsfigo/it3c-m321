package ch.benedict.m321.chatservice.repository;

import ch.benedict.m321.chatservice.dto.ChatMessage;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Liest den Verlauf eines Raums aus PostgreSQL.
 *
 * Der chat-service liest nur. Geschrieben wird die Tabelle message allein vom
 * batch-writer, der sie auch anlegt (Spezifikation 2, «Herkunft des Verlaufs»).
 * Bewusst JdbcTemplate statt JPA: Das SQL steht sichtbar hier und nicht
 * versteckt hinter Entities und Annotationen.
 */
@Repository
@RequiredArgsConstructor
public class MessageRepository {

    /** Wie viele Nachrichten der Verlauf höchstens liefert (Spezifikation 2, GET /messages). */
    private static final int HISTORY_SIZE = 50;

    /**
     * Die innere Abfrage holt die 50 neuesten Nachrichten über den Index
     * (room_id, sent_at DESC). Die äussere dreht sie um, damit die älteste oben steht.
     * "id" als zweites Sortierfeld macht die Reihenfolge eindeutig, auch wenn zwei
     * Nachrichten dieselbe Zeit haben.
     */
    private static final String SELECT_LATEST = """
            SELECT * FROM (
                SELECT id, room_id, sender_id, sender_name, content, sent_at
                FROM message
                WHERE room_id = ?
                ORDER BY sent_at DESC, id DESC
                LIMIT ?
            ) AS latest
            ORDER BY sent_at, id
            """;

    private final JdbcTemplate jdbcTemplate;

    /**
     * Liefert die letzten 50 Nachrichten des Raums, älteste zuerst.
     * Ist die Datenbank nicht erreichbar, wirft JdbcTemplate eine
     * DataAccessException. Daraus macht der MessageExceptionHandler eine 503.
     */
    public List<ChatMessage> findLatest(UUID roomId) {
        return jdbcTemplate.query(SELECT_LATEST, this::mapRow, roomId, HISTORY_SIZE);
    }

    /**
     * Macht aus einer Zeile der Tabelle eine ChatMessage, dieselbe Form wie im Stream.
     * Jede Spalte einzeln in eine Variable, damit man die Übersetzung Zeile für
     * Zeile lesen kann.
     */
    private ChatMessage mapRow(ResultSet row, int rowNumber) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        UUID roomId = row.getObject("room_id", UUID.class);
        String senderId = row.getString("sender_id");
        String senderName = row.getString("sender_name");
        String content = row.getString("content");
        Timestamp sentAtTimestamp = row.getTimestamp("sent_at");
        Instant sentAt = sentAtTimestamp.toInstant();
        return new ChatMessage(id, roomId, senderId, senderName, content, sentAt);
    }
}
