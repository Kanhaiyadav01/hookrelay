const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    encryptSecret,
    decryptSecret
} = require("../src/secrets");

const key = crypto.randomBytes(32);
const id = crypto.randomUUID();
const secret = "test-signing-secret";

test("encrypts and decrypts a signing secret", () => {
    const encrypted = encryptSecret(secret, id, key);

    assert.notEqual(encrypted, secret);

    assert.equal(
        decryptSecret(encrypted, id, key),
        secret
    );
});

test("rejects an incorrect encryption key", () => {
    const encrypted = encryptSecret(secret, id, key);

    assert.throws(() => {
        decryptSecret(
            encrypted,
            id,
            crypto.randomBytes(32)
        );
    });
});

test("rejects a different destination ID", () => {
    const encrypted = encryptSecret(secret, id, key);

    assert.throws(() => {
        decryptSecret(
            encrypted,
            crypto.randomUUID(),
            key
        );
    });
});

test("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret(secret, id, key);

    const last = encrypted.slice(-1);

    const tampered = encrypted.slice(0, -1)
        + (last === "0" ? "1" : "0");

    assert.throws(() => {
        decryptSecret(tampered, id, key);
    });
});