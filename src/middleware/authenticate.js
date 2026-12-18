const crypto = require("node:crypto");
const pool = require("../db");

async function authenticate(req, res, next) {
    const apiKey = req.get("X-API-Key");

    if (!apiKey || !/^hr_[a-f0-9]{64}$/.test(apiKey)) {
        return res.status(401).json({
            error: "Invalid or missing API key"
        });
    }

    try {
        const keyHash = crypto
            .createHash("sha256")
            .update(apiKey)
            .digest("hex");

        const result = await pool.query(
            `SELECT tenant_id
             FROM api_keys
             WHERE key_hash = $1
             AND revoked_at IS NULL`,
            [keyHash]
        );

        if (result.rowCount === 0) {
            return res.status(401).json({
                error: "Invalid or missing API key"
            });
        }

        req.tenantId = result.rows[0].tenant_id;

        next();

    } catch (error) {
        console.error(error.message);

        return res.status(503).json({
            error: "Authentication service unavailable"
        });
    }
}

module.exports = authenticate;