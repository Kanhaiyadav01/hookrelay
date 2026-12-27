BEGIN;

ALTER TABLE deliveries
ADD COLUMN lease_expires_at TIMESTAMPTZ;

ALTER TABLE deliveries
ADD COLUMN claim_token UUID;

COMMIT;