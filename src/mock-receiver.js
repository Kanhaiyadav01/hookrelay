require("dotenv").config();

const express = require("express");

const {
    verifyWebhook
} = require("./webhook-signature");

const app = express();

const SIGNING_SECRET =
    process.env.WEBHOOK_SIGNING_SECRET;

if (!SIGNING_SECRET) {
    throw new Error("Signing secret is required");
}

app.post(
    "/webhook",
    express.raw({
        type: "application/json",
        limit: "100kb",
        inflate: false
    }),

    (req, res) => {
        const signature = req.get(
            "X-HookRelay-Signature"
        );

        const timestamp = req.get(
            "X-HookRelay-Timestamp"
        );

        const valid = Buffer.isBuffer(req.body)
            && verifyWebhook(
                SIGNING_SECRET,
                timestamp,
                req.body,
                signature
            );

        if (!valid) {
            return res.status(401).json({
                error: "Invalid or expired signature"
            });
        }

        let body;

        try {
            body = JSON.parse(
                req.body.toString("utf8")
            );
        } catch {
            return res.status(400).json({
                error: "Invalid JSON"
            });
        }

        console.log("Verified webhook:", body.eventId);

        if (body.payload?.simulateFailure) {
            return res.status(503).json({
                error: "Warehouse unavailable"
            });
        }

        return res.status(200).json({
            received: true
        });
    }
);

app.listen(4000, "127.0.0.1", () => {
    console.log(
        "Secure warehouse running on port 4000"
    );
});