const test = require("node:test");
const assert = require("node:assert/strict");

const {
    signWebhook,
    verifyWebhook
} = require("../src/webhook-signature");

const secret = "test-only-secret";
const now = 1700000000000;
const timestamp = String(now / 1000);
const body = '{"amount":60000}';

const signature = signWebhook(
    secret,
    timestamp,
    body
);

test("accepts genuine signature", () => {
    assert.equal(
        verifyWebhook(
            secret,
            timestamp,
            body,
            signature,
            now
        ),
        true
    );
});

test("rejects modified payload", () => {
    assert.equal(
        verifyWebhook(
            secret,
            timestamp,
            '{"amount":100}',
            signature,
            now
        ),
        false
    );
});

test("rejects expired signature", () => {
    assert.equal(
        verifyWebhook(
            secret,
            timestamp,
            body,
            signature,
            now + 301000
        ),
        false
    );
});

test("rejects wrong signing secret", () => {
    assert.equal(
        verifyWebhook(
            "wrong-secret",
            timestamp,
            body,
            signature,
            now
        ),
        false
    );
});