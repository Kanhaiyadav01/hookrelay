require("dotenv").config();

const pool = require("./db");
const { signWebhook } = require("./webhook-signature");

const SIGNING_SECRET =
    process.env.WEBHOOK_SIGNING_SECRET;

if (!SIGNING_SECRET) {
    throw new Error("Signing secret is required");
}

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
            attempts = attempts + 1,
            lease_expires_at = NOW() + INTERVAL '30 seconds',
            claim_token = gen_random_uuid()
        FROM selected_delivery s
        WHERE d.id = s.id
        RETURNING
            d.id,
          d.attempts,
          d.claim_token,
          d.lease_expires_at,
           s.event_id,
          s.type,
          s.payload
    `);

  return result.rows[0];
}

// Send webhook
async function sendWebhook(delivery) {
    const body = JSON.stringify({
        eventId: delivery.event_id,
        type: delivery.type,
        payload: delivery.payload
    });

    const timestamp = String(
        Math.floor(Date.now() / 1000)
    );

    const signature = signWebhook(
        SIGNING_SECRET,
        timestamp,
        body
    );

    const response = await fetch(
        "http://127.0.0.1:4000/webhook",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-HookRelay-Signature": signature,
                "X-HookRelay-Timestamp": timestamp
            },
            body,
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
    delivery,
    status,
    error = null,
    nextAttempt = null
) {
    const result = await pool.query(
        `UPDATE deliveries
         SET status = $1,
             last_error = $2,
             next_attempt_at = COALESCE(
                 $3::timestamptz,
                 next_attempt_at
             ),
             claim_token = NULL,
             lease_expires_at = NULL
         WHERE id = $4
         AND claim_token = $5
         AND status = 'processing'
         AND lease_expires_at > NOW()`,
        [
            status,
            error,
            nextAttempt,
            delivery.id,
            delivery.claim_token
        ]
    );

    if (result.rowCount === 0) {
        console.log("Claim expired or ownership lost:", delivery.id);
    }

    return result.rowCount;
}

// Schedule the next retry
async function scheduleRetry(delivery, error) {
    if (delivery.attempts >= MAX_ATTEMPTS) {
        const updated = await updateDeliveryStatus(
            delivery,
            "failed",
            error
        );

        if (updated === 1) {
            console.log("Maximum attempts reached");
        }

        return;
    }

    const delay = calculateRetryDelay(delivery.attempts);

    const nextAttempt = new Date(Date.now() + delay);

    const updated = await updateDeliveryStatus(
        delivery,
        "pending",
        error,
        nextAttempt
    );

    if (updated === 1) {
        console.log(`Retry scheduled in ${delay} ms`);
    }
}


async function recoverExpiredDeliveries() {
    const result = await pool.query(`
        WITH expired AS (
            SELECT d.id
            FROM deliveries d
            JOIN events e ON d.event_id = e.id
            JOIN destinations dest
                ON d.destination_id = dest.id

            WHERE d.status = 'processing'
            AND (
                d.lease_expires_at <= NOW()
                OR d.lease_expires_at IS NULL
            )
            AND e.type = 'test.delivery'
            AND dest.url = 'https://hookrelay.test/webhook'

            ORDER BY d.created_at ASC, d.id ASC
            LIMIT 50
            FOR UPDATE OF d SKIP LOCKED
        )
        UPDATE deliveries d
        SET
            status = CASE
                WHEN d.attempts >= $1 THEN 'failed'
                ELSE 'pending'
            END,
            next_attempt_at = NOW(),
            last_error = 'Worker lease expired',
            lease_expires_at = NULL,
            claim_token = NULL
        FROM expired
        WHERE d.id = expired.id
        RETURNING d.id, d.status
    `, [MAX_ATTEMPTS]);

    for (const delivery of result.rows) {
        console.log("Recovered:", delivery.id, delivery.status);
    }
}

// Process one delivery
async function processDelivery() {
    await recoverExpiredDeliveries();

    const delivery = await claimDelivery();

    if (!delivery) {
        console.log("No eligible deliveries");
        return;
    }

    console.log("Claimed:", delivery.id);
    console.log("Attempt:", delivery.attempts);
    console.log("Token:", delivery.claim_token);
    console.log("Lease expires:", delivery.lease_expires_at);

    // Development-only crash simulation
    if (process.argv.includes("--crash-after-claim")) {
        console.log("Simulating worker crash");
        process.exit(1);
    }

    let response;

    try {
        response = await sendWebhook(delivery);
    } catch (error) {
        await scheduleRetry(delivery, error.message);
        return;
    }

    if (response.ok) {
        const updated = await updateDeliveryStatus(
            delivery,
            "delivered"
        );

        if (updated === 1) {
            console.log("Delivery successful");
        }

    } else if (
        response.status === 429 ||
        response.status >= 500
    ) {
        await scheduleRetry(
            delivery,
            `HTTP ${response.status}`
        );

    } else {
        const updated = await updateDeliveryStatus(
            delivery,
            "failed",
            `HTTP ${response.status}`
        );

        if (updated === 1) {
            console.log("Permanent failure");
        }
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

    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

const task = process.argv.includes("--watch") ? runWorker() : processDelivery();

task.catch(console.error).finally(() => pool.end());
