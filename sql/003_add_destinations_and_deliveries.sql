BEGIN;

CREATE TABLE destinations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    event_type TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (tenant_id, url, event_type),
    UNIQUE (tenant_id, id)
);

ALTER TABLE events
ADD CONSTRAINT events_tenant_id_unique
UNIQUE (tenant_id, id);

CREATE TABLE deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    event_id UUID NOT NULL,
    destination_id UUID NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    FOREIGN KEY (tenant_id, event_id)
        REFERENCES events(tenant_id, id),

    FOREIGN KEY (tenant_id, destination_id)
        REFERENCES destinations(tenant_id, id),

    UNIQUE (event_id, destination_id),

    CHECK (attempts >= 0),

    CHECK (status IN (
        'pending', 'processing', 'delivered', 'failed'
    ))
);

COMMIT;