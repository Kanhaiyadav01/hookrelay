
const express = require("express");

const app = express();

// Middleware

app.use(express.json());

const events = [];


app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        service: "hookrelay"
    });
});

app.post("/events", (req, res) => {
    const { type, payload } = req.body ?? {};

    if (
        typeof type !== "string" ||
        type.trim() === "" ||
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        return res.status(400).json({
            error: "Valid type and payload are required"
        });
    }

    const event = {
        id: events.length + 1,
        type: type,
        payload: payload,
        status: "pending",
        createdAt: new Date().toISOString()
    }

    events.push(event);

    res.status(201).json(event);
});

app.get("/events", (req, res) => {
    res.status(200).json(events);
});

app.listen(3000, "127.0.0.1", () => {
    console.log("HookRelay server running on port 3000");
});
