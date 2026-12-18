require("dotenv").config();
const authenticate = require("./middleware/authenticate.js");
const express = require("express");
const pool = require("./db");

const app = express();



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

    try {
        const result = await pool.query(
            `INSERT INTO events
                (tenant_id, idempotency_key, type, payload)
             VALUES ($1, $2, $3, $4::jsonb)
             ON CONFLICT (tenant_id, idempotency_key)
             DO NOTHING
             RETURNING *`,
            [tenantId, key, type, JSON.stringify(payload)]
        );

        if (result.rowCount === 1) {
            return res.status(201).json(result.rows[0]);
        }

        const existing = await pool.query(
            `SELECT *,
                (type = $3 AND payload = $4::jsonb)
                AS same_request
             FROM events
             WHERE tenant_id = $1
             AND idempotency_key = $2`,
            [tenantId, key, type, JSON.stringify(payload)]
        );

        const event = existing.rows[0];

        if (!event || !event.same_request) {
            return res.status(409).json({
                error: "Idempotency key conflict"
            });
        }

        delete event.same_request;

        return res.status(200).json(event);

    } catch (error) {
        console.error(error.message);

        return res.status(500).json({
            error: "Unable to store event"
        });
    }
});

// db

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

app.listen(3000, "127.0.0.1", () => {
    console.log("HookRelay server running on port 3000");
});
