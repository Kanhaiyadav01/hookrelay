require("dotenv").config();

const pool = require("./db");

const MAX_ATTEMPTS = 5;
const BASE_DELAY = 5000;

// Calculate exponential backoff with jitter
function calculateRetryDelay(attempts) {
    const jitter = Math.floor(Math.random() * 1000);

    return BASE_DELAY * 2 ** (attempts - 1) + jitter;
}

// Claim one eligible delivery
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
            AND d.next_attempt_at <= NOW()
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
        RETURNING
            d.id,
            d.attempts,
            s.event_id,
            s.type,
            s.payload
    `);

    return result.rows[0];
}

// Send webhook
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

    return {
        ok: response.ok,
        status: response.status
    };
}

// Update final delivery status
async function updateDeliveryStatus(
    id,
    status,
    error = null
) {
    const result = await pool.query(
        `UPDATE deliveries
         SET status = $1,
             last_error = $2
         WHERE id = $3
         AND status = 'processing'`,
        [status, error, id]
    );

    return result.rowCount;
}

// Schedule the next retry
async function scheduleRetry(delivery, error) {
    if (delivery.attempts >= MAX_ATTEMPTS) {
        await updateDeliveryStatus(
            delivery.id,
            "failed",
            error
        );

        console.log("Maximum attempts reached");
        return;
    }

    const delay = calculateRetryDelay(delivery.attempts);

    const nextAttempt = new Date(Date.now() + delay);

    const result = await pool.query(
        `UPDATE deliveries
         SET status = 'pending',
             next_attempt_at = $1,
             last_error = $2
         WHERE id = $3
         AND status = 'processing'`,
        [nextAttempt, error, delivery.id]
    );

    if (result.rowCount === 1) {
        console.log(`Retry scheduled in ${delay} ms`);
    }
}

// Process one delivery
async function processDelivery() {
    const delivery = await claimDelivery();

    if (!delivery) {
        console.log("No eligible deliveries");
        return;
    }

    console.log("Claimed:", delivery.id);
    console.log("Attempt:", delivery.attempts);

    let response;

    try {
        response = await sendWebhook(delivery);
    } catch (error) {
        await scheduleRetry(delivery, error.message);
        return;
    }

    if (response.ok) {
        await updateDeliveryStatus(
            delivery.id,
            "delivered"
        );

        console.log("Delivery successful");

    } else if (
        response.status === 429 ||
        response.status >= 500
    ) {
        await scheduleRetry(
            delivery,
            `HTTP ${response.status}`
        );

    } else {
        await updateDeliveryStatus(
            delivery.id,
            "failed",
            `HTTP ${response.status}`
        );

        console.log("Permanent failure");
    }
}

// Run continuously
async function runWorker() {
    while (true) {
        try {
            await processDelivery();
        } catch (error) {
            console.error(error.message);
        }

        await new Promise(resolve =>
            setTimeout(resolve, 5000)
        );
    }
}

const task = process.argv.includes("--watch")
    ? runWorker()
    : processDelivery();

task
    .catch(console.error)
    .finally(() => pool.end());