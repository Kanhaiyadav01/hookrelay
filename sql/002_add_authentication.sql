BEGIN;

CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    key_hash TEXT NOT NULL UNIQUE,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE events
ADD COLUMN tenant_id UUID REFERENCES tenants(id);

WITH legacy AS (
    INSERT INTO tenants (name)
    VALUES ('Legacy development')
    RETURNING id
)
UPDATE events
SET tenant_id = legacy.id
FROM legacy
WHERE events.tenant_id IS NULL;

ALTER TABLE events
ALTER COLUMN tenant_id SET NOT NULL;

ALTER TABLE events
DROP CONSTRAINT events_idempotency_key_key;

ALTER TABLE events
ADD CONSTRAINT events_tenant_key_unique
UNIQUE (tenant_id, idempotency_key);

COMMIT;