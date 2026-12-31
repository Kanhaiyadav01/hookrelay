BEGIN;

ALTER TABLE destinations
ADD COLUMN signing_secret_encrypted TEXT;

COMMIT;