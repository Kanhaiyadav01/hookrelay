require("dotenv").config();
const authenticate = require("./middleware/authenticate.js");
const express = require("express");
const pool = require("./db");

const app = express();

const { randomUUID } = require("node:crypto");

const {
    masterKey,
    newSecret,
    encryptSecret
} = require("./secrets");

const {
    validateDestination
} = require("./outbound");

masterKey();



app.use(express.json());


app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        service: "hookrelay"
    });
});

app.post("/events", authenticate, async (req, res) => {
    const { type, payload } = req.body ?? {};
    const key = req.get("Idempotency-Key");
    const tenantId = req.tenantId;

    if (
        typeof type !== "string" ||
        type.trim() === "" ||
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        return res.status(400).json({
            error: "Valid type and payload are required"
        });
    }

    if (!key || !key.trim() || key.length > 200) {
        return res.status(400).json({
            error: "Valid Idempotency-Key is required"
        });
    }

    let client;

try {
    client = await pool.connect();

    await client.query("BEGIN");

    const result = await client.query(
        `INSERT INTO events
            (tenant_id, idempotency_key, type, payload)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (tenant_id, idempotency_key)
         DO NOTHING
         RETURNING *`,
        [tenantId, key, type, JSON.stringify(payload)]
    );

    if (result.rowCount === 1) {
        const event = result.rows[0];

        await client.query(
            `INSERT INTO deliveries
                (tenant_id, event_id, destination_id)
             SELECT tenant_id, $1, id
             FROM destinations
             WHERE tenant_id = $2
             AND event_type = $3
             AND is_active = TRUE`,
            [event.id, tenantId, type]
        );

        await client.query("COMMIT");

        return res.status(201).json(event);
    }

    const existing = await client.query(
        `SELECT *,
            (type = $3 AND payload = $4::jsonb)
            AS same_request
         FROM events
         WHERE tenant_id = $1
         AND idempotency_key = $2`,
        [tenantId, key, type, JSON.stringify(payload)]
    );

    await client.query("COMMIT");

    const event = existing.rows[0];

    if (!event || !event.same_request) {
        return res.status(409).json({
            error: "Idempotency key conflict"
        });
    }

    delete event.same_request;

    return res.status(200).json(event);

} catch (error) {
    if (client) {
        try {
            await client.query("ROLLBACK");
        } catch {
            client.release(true);
            client = null;
        }
    }

    console.error(error.message);

    return res.status(500).json({
        error: "Unable to store event"
    });

} finally {
    if (client) client.release();
}
});

app.post(
    "/destinations/:id/signing-secret",
    authenticate,
    async (req, res) => {
        const { id } = req.params;

        if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) {
            return res.status(400).json({
                error: "Invalid destination ID"
            });
        }

        const destinationId = id.toLowerCase();

        try {
            const secret = newSecret();

            const encrypted = encryptSecret(
                secret,
                destinationId
            );

            const result = await pool.query(
                `UPDATE destinations
                 SET signing_secret_encrypted = $1
                 WHERE id = $2
                 AND tenant_id = $3
                 RETURNING id`,
                [
                    encrypted,
                    destinationId,
                    req.tenantId
                ]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: "Destination not found"
                });
            }

            res.setHeader("Cache-Control", "no-store");

            return res.status(200).json({
                destinationId,
                signingSecret: secret
            });

        } catch (error) {
            console.error(error.message);

            return res.status(500).json({
                error: "Unable to rotate signing secret"
            });
        }
    }
);

app.get("/events", authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM events
             WHERE tenant_id = $1
             ORDER BY created_at DESC`,
            [req.tenantId]
        );

        return res.status(200).json(result.rows);

    } catch (error) {
        console.error(error.message);

        return res.status(500).json({
            error: "Unable to retrieve events"
        });
    }
});

app.post("/destinations", authenticate, async (req, res) => {
    const { name, url, eventType } = req.body ?? {};

    if (
        typeof name !== "string" || !name.trim() ||
        typeof url !== "string" || !url.trim() ||
        typeof eventType !== "string" || !eventType.trim()
    ) {
        return res.status(400).json({
            error: "Name, URL and event type are required"
        });
    }

    let parsedUrl;

    try {
        parsedUrl = validateDestination(url);
    } catch {
        return res.status(400).json({
            error: "Destination URL is not allowed"
        });
    }

    try {
        const id = randomUUID();

        const signingSecret = newSecret();

        const encryptedSecret = encryptSecret(
            signingSecret,
            id
        );

        const result = await pool.query(
            `INSERT INTO destinations
                (id, tenant_id, name, url, event_type,
                 signing_secret_encrypted)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (tenant_id, url, event_type)
             DO NOTHING
             RETURNING id, tenant_id, name, url,
                       event_type, is_active, created_at`,
            [
                id,
                req.tenantId,
                name.trim(),
                parsedUrl.href,
                eventType.trim(),
                encryptedSecret
            ]
        );

        if (result.rowCount === 0) {
            return res.status(409).json({
                error: "Destination already registered"
            });
        }

        res.setHeader("Cache-Control", "no-store");

        return res.status(201).json({
            ...result.rows[0],
            signingSecret
        });

    } catch (error) {
        console.error(error.message);

        return res.status(500).json({
            error: "Unable to register destination"
        });
    }
});

app.get("/destinations" , authenticate , async(req, res) => {
    try{
        const result = await pool.query(
            `SELECT id, tenant_id, name, url,
            event_type, is_active, created_at
           FROM destinations
            WHERE tenant_id = $1
            ORDER BY created_at DESC`,
            [req.tenantId]
        );

        return res.status(200).json(result.rows);
    } catch (error) {
        console.error(error.message);

        return res.status(500).json({
            error: "Unable to retrieve destinations"
        });
    }
});

app.get("/deliveries", authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                d.id,
                d.event_id,
                e.type AS event_type,
                dest.name AS destination_name,
                d.status,
                d.attempts,
                d.created_at
             FROM deliveries d
             JOIN events e
                ON d.event_id = e.id
             JOIN destinations dest
                ON d.destination_id = dest.id
             WHERE d.tenant_id = $1
             ORDER BY d.created_at DESC, d.id DESC
             LIMIT 100`,
            [req.tenantId]
        );

        return res.status(200).json(result.rows);

    } catch (error) {
        console.error(error.message);

        return res.status(500).json({
            error: "Unable to retrieve deliveries"
        });
    }
});



app.listen(3000, "127.0.0.1", () => {
    console.log("HookRelay server running on port 3000");
});
