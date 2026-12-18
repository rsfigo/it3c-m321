-- Nur für die Tests: dieselbe Tabelle wie batch-writer/src/main/resources/schema.sql.
-- Im echten System legt der batch-writer sie an. Im Test läuft er nicht, darum
-- legt der Testcontainer sie beim Start mit diesem Skript selbst an.
-- Ändert sich schema.sql, muss diese Kopie mitgeändert werden.

CREATE TABLE message (
    id          UUID        PRIMARY KEY,
    room_id     UUID        NOT NULL,
    sender_id   VARCHAR     NOT NULL,
    sender_name VARCHAR     NOT NULL,
    content     TEXT        NOT NULL,
    sent_at     TIMESTAMPTZ NOT NULL
);

CREATE INDEX message_room_id_sent_at_idx
    ON message (room_id, sent_at DESC);
