const crypto = require("node:crypto");

function signWebhook(secret, timestamp, body) {
    return crypto
        .createHmac("sha256", secret)
        .update(timestamp + ".")
        .update(body)
        .digest("hex");
}

function verifyWebhook(
    secret,
    timestamp,
    body,
    signature,
    now = Date.now()
) {
    if (
        !secret ||
        typeof timestamp !== "string" ||
        !/^\d{1,12}$/.test(timestamp) ||
        typeof signature !== "string" ||
        !/^[a-f0-9]{64}$/.test(signature)
    ) {
        return false;
    }

    const currentTime = Math.floor(now / 1000);

    if (
        Math.abs(currentTime - Number(timestamp)) > 300
    ) {
        return false;
    }

    const expected = signWebhook(
        secret,
        timestamp,
        body
    );

    return crypto.timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(signature, "hex")
    );
}

module.exports = {
    signWebhook,
    verifyWebhook
};