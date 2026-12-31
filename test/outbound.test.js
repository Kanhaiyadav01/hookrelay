const test = require("node:test");
const assert = require("node:assert/strict");

const {
    publicIPv4,
    validateDestination,
    resolvePublicIPv4
} = require("../src/outbound");

test("accepts a public IPv4 address", () => {
    assert.equal(publicIPv4("8.8.8.8"), true);
});

test("rejects private and loopback addresses", () => {
    assert.equal(publicIPv4("127.0.0.1"), false);
    assert.equal(publicIPv4("10.0.0.1"), false);
    assert.equal(publicIPv4("192.168.1.1"), false);
});

test("rejects an unsafe destination URL", () => {
    assert.throws(() => {
        validateDestination("http://unapproved.example.com");
    });
});

test("rejects unsafe DNS results", async () => {
    const fakeLookup = async () => [
        { address: "127.0.0.1", family: 4 }
    ];

    await assert.rejects(
        resolvePublicIPv4("example.com", fakeLookup)
    );
});