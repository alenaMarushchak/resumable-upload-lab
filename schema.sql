CREATE TABLE uploads (
                         id            UUID PRIMARY KEY,
                         user_id       TEXT    NOT NULL,
                         file_hash     TEXT    NOT NULL,
                         file_size     BIGINT  NOT NULL,
                         part_size     INTEGER NOT NULL,
                         s3_key        TEXT    NOT NULL,
                         s3_upload_id  TEXT    NOT NULL,
                         status        TEXT    NOT NULL DEFAULT 'IN_PROGRESS'
                             CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'ABORTED')),
                         expires_at    TIMESTAMPTZ NOT NULL
);


CREATE TABLE upload_parts (
   upload_id     UUID NOT NULL REFERENCES uploads(id),
   chunk_number  INT  NOT NULL CHECK (chunk_number BETWEEN 1 AND 10000),
   etag          TEXT NOT NULL,
   chunk_hash    TEXT NOT NULL,
   PRIMARY KEY (upload_id, chunk_number)
);

CREATE UNIQUE INDEX one_active_upload
    ON uploads (user_id, file_hash)
    WHERE status = 'IN_PROGRESS';