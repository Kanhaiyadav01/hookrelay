require("dotenv").config();

const pool = require("./db");

// 1. Claim one pending delivery

async function claimDelivery() {
    const result = await pool.query(`
        WITH selected_delivery AS (
            SELECT
                d.id,
                e.id AS event_id,
                e.type,
                e.payload
            FROM deliveries d
            JOIN events e ON d.event_id = e.id
            JOIN destinations dest
                ON d.destination_id = dest.id
            WHERE d.status = 'pending'
            AND e.type = 'test.delivery'
            AND dest.url = 'https://hookrelay.test/webhook'
            ORDER BY d.created_at ASC, d.id ASC
            LIMIT 1
            FOR UPDATE OF d SKIP LOCKED
        )
        UPDATE deliveries d
        SET
            status = 'processing',
            attempts = attempts + 1
        FROM selected_delivery s
        WHERE d.id = s.id
        RETURNING d.id, s.event_id, s.type, s.payload;
    `);

    return result.rows[0];
}

// 2. Send the actual webhook

async function sendWebhook(delivery) {
    const response = await fetch(
        "http://127.0.0.1:4000/webhook",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                eventId: delivery.event_id,
                type: delivery.type,
                payload: delivery.payload
            }),
            signal: AbortSignal.timeout(5000),
            redirect: "error"
        }
    );

    await response.body?.cancel();

    return response.ok;
}

// 3. Update delivery status

async function updateDeliveryStatus(id, status) {
    const result = await pool.query(
        `UPDATE deliveries
         SET status = $1
         WHERE id = $2
         AND status = 'processing'`,
        [status, id]
    );

    return result.rowCount;
}

// 4. Connect all the functions

async function main() {
    const delivery = await claimDelivery();

    if (!delivery) {
        console.log("No pending test deliveries");
        return;
    }

    console.log("Claimed delivery:", delivery.id);

    let status;

    try {
        const success = await sendWebhook(delivery);

        status = success ? "delivered" : "failed";

    } catch (error) {
        console.error(error.message);
        status = "failed";
    }

    const updated = await updateDeliveryStatus(
        delivery.id,
        status
    );

    if (updated === 1) {
        console.log("Delivery status:", status);
    } else {
        console.error("Delivery status update failed");
    }
}

main()
    .catch(console.error)
    .finally(() => pool.end());