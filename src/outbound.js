const https = require("node:https");
const dns = require("node:dns/promises");
const net = require("node:net");

const LOCAL_TEST_URL = "https://hookrelay.test/webhook";

const blocked = new net.BlockList();

for (const [address, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4]
]) {
    blocked.addSubnet(address, prefix, "ipv4");
}

function publicIPv4(address) {
    return net.isIPv4(address)
        && !blocked.check(address, "ipv4");
}

function validateDestination(raw) {
    const url = new URL(raw);

    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.hash ||
        (url.port && url.port !== "443")
    ) {
        throw new Error("Invalid destination URL");
    }

    if (
        process.env.ALLOW_LOCAL_TEST === "true" &&
        url.href === LOCAL_TEST_URL
    ) {
        return url;
    }

    const allowed = (process.env.ALLOWED_WEBHOOK_HOSTS || "")
        .split(",")
        .map(host => host.trim().toLowerCase())
        .filter(Boolean);

    if (
        net.isIP(url.hostname) ||
        !allowed.includes(url.hostname)
    ) {
        throw new Error("Destination host is not allowed");
    }

    return url;
}

async function withTimeout(promise, milliseconds) {
    let timer;

    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error("DNS timeout"));
                }, milliseconds);
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

async function resolvePublicIPv4(host, lookup = dns.lookup) {
    const records = await withTimeout(
        lookup(host, {
            family: 4,
            all: true
        }),
        2000
    );

    if (
        records.length === 0 ||
        records.some(record => !publicIPv4(record.address))
    ) {
        throw new Error("Unsafe destination IP");
    }

    return records[0].address;
}

async function postWebhook(
    raw,
    headers,
    body,
    beforeSend = async () => true
) {
    const url = validateDestination(raw);

    if (url.href === LOCAL_TEST_URL) {
        if (!await beforeSend()) {
            return { deferred: true };
        }

        const response = await fetch(
            "http://127.0.0.1:4000/webhook",
            {
                method: "POST",
                headers,
                body,
                redirect: "error",
                signal: AbortSignal.timeout(5000)
            }
        );

        await response.body?.cancel();

        return {
            ok: response.ok,
            status: response.status
        };
    }

    const ip = await resolvePublicIPv4(url.hostname);

    if (!await beforeSend()) {
        return { deferred: true };
    }

    return new Promise((resolve, reject) => {
        const request = https.request(url, {
            method: "POST",
            headers,
            agent: false,
            family: 4,
            lookup(host, options, callback) {
                if (options.all) {
                    return callback(null, [
                        { address: ip, family: 4 }
                    ]);
                }

                callback(null, ip, 4);
            }
        }, response => {
            const status = response.statusCode;

            response.destroy();

            resolve({
                ok: status >= 200 && status < 300,
                status
            });
        });

        const timer = setTimeout(() => {
            request.destroy(new Error("Request timeout"));
        }, 5000);

        request.on("close", () => clearTimeout(timer));
        request.on("error", reject);

        request.end(body);
    });
}

module.exports = {
    publicIPv4,
    validateDestination,
    resolvePublicIPv4,
    postWebhook
};