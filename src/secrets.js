const crypto = require("node:crypto");

function masterKey() {
    const key = process.env.WEBHOOK_MASTER_KEY;

    if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
        throw new Error("Invalid master encryption key");
    }

    return Buffer.from(key, "hex");
}

function newSecret() {
    return crypto.randomBytes(32).toString("hex");
}

function encryptSecret(secret, destinationId, key = masterKey()) {
    const iv = crypto.randomBytes(12);

    const cipher = crypto.createCipheriv(
        "aes-256-gcm",
        key,
        iv
    );

    cipher.setAAD(Buffer.from(destinationId));

    const encrypted = Buffer.concat([
        cipher.update(secret, "utf8"),
        cipher.final()
    ]);

    const tag = cipher.getAuthTag();

    return [
        iv.toString("hex"),
        tag.toString("hex"),
        encrypted.toString("hex")
    ].join(":");
}

function decryptSecret(value, destinationId, key = masterKey()) {
    const [iv, tag, encrypted] = value.split(":");

    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(iv, "hex")
    );

    decipher.setAAD(Buffer.from(destinationId));

    decipher.setAuthTag(Buffer.from(tag, "hex"));

    return Buffer.concat([
        decipher.update(Buffer.from(encrypted, "hex")),
        decipher.final()
    ]).toString("utf8");
}

module.exports = {
    masterKey,
    newSecret,
    encryptSecret,
    decryptSecret
};