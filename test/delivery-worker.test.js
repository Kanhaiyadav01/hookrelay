const assert = require("node:assert/strict");
const { after, test } = require("node:test");

const dbPath = require.resolve("../src/db");
const workerPath = require.resolve("../src/delivery-worker");
const originalDbModule = require.cache[dbPath];
const queries = [];

require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
        end: async () => {},
        query: async (...query) => {
            queries.push(query);
        }
    }
};

delete require.cache[workerPath];
const { updateDeliveryStatus } = require(workerPath);

after(() => {
    delete require.cache[workerPath];
    if (originalDbModule) {
        require.cache[dbPath] = originalDbModule;
    } else {
        delete require.cache[dbPath];
    }
});

test("updates only a processing delivery with parameterized values", async () => {
    await updateDeliveryStatus("delivery-123", "delivered");

    assert.equal(queries.length, 1);
    assert.match(queries[0][0], /UPDATE\s+deliveries/i);
    assert.match(queries[0][0], /SET\s+status\s*=\s*\$1/i);
    assert.match(queries[0][0], /WHERE\s+id\s*=\s*\$2\s+AND\s+status\s*=\s*'processing'/i);
    assert.deepEqual(queries[0][1], ["delivered", "delivery-123"]);
});
