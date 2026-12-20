require("dotenv").config();

const pool = require("./db");

async function processDeliveries() {
    try {

        // Fetch 5 pending deliveries
        const result = await pool.query(
        `SELECT * FROM deliveries WHERE status = 'pending'
        ORDER BY created_at ASC 
        LIMIT 5`
        );

        // Check if any deliveries exist
        if(result.rows.length === 0){
            console.log("No pending deliveries")
            return;
        }

        for (const delivery of result.rows) {
            console.log(delivery.id);
            console.log(delivery.status);
        }
    } catch (error) {
        console.error(error.message);
    }
}

async function runWorker() {
    await processDeliveries();

    setTimeout(runWorker, 5000);
}

// Preview a claim without persisting any status changes.
async function claimDeliveries() {
    const client = await pool.connect();
    let discard = false;
    try {
        await client.query("BEGIN");
        try {
            const result = await client.query(`
                WITH selected_deliveries AS (
                    SELECT id
                    FROM deliveries
                    WHERE status = 'pending'
                    ORDER BY created_at ASC, id ASC
                    LIMIT 5
                    FOR UPDATE SKIP LOCKED
                )
                UPDATE deliveries
                SET status = 'processing'
                WHERE id IN (SELECT id FROM selected_deliveries)
                RETURNING *
            `);

            console.table(result.rows, ["id", "status"]);
            return result.rows;
        } finally {
            discard = true;
            await client.query("ROLLBACK");
            discard = false;
        }
    } finally {
        client.release(discard);
    }
}

if (process.argv.includes("--dry-run")) {
    claimDeliveries()
        .finally(() => pool.end())
        .catch((error) => {
            console.error(error.message);
            process.exitCode = 1;
        });
} else {
    runWorker();
}
