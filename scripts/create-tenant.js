require("dotenv").config();

const crypto = require("node:crypto");
const pool = require("../src/db");

async function createTenant() {
    const name = process.argv[2];

    if (!name || !name.trim()) {
        throw new Error("Tenant name is required");
    }

    const apiKey =
        "hr_" + crypto.randomBytes(32).toString("hex");

    const keyHash = crypto
        .createHash("sha256")
        .update(apiKey)
        .digest("hex");

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const result = await client.query(
            "INSERT INTO tenants (name) VALUES ($1) RETURNING id",
            [name]
        );

        const tenantId = result.rows[0].id;

        await client.query(
            `INSERT INTO api_keys (tenant_id, key_hash)
             VALUES ($1, $2)`,
            [tenantId, keyHash]
        );

        await client.query("COMMIT");

        console.log("Tenant:", name);
        console.log("Tenant ID:", tenantId);
        console.log("API Key:", apiKey);
        console.log("Save this key securely.");

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

createTenant()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());