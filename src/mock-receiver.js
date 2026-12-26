const express = require("express");

const app = express();

app.use(express.json());

app.post("/webhook", (req, res) => {
    console.log("Received webhook:", req.body);

    if (req.body.payload?.simulateFailure) {
        return res.status(503).json({
            error: "Warehouse unavailable"
        });
    }

    return res.status(200).json({
        received: true
    });
});

app.listen(4000, "127.0.0.1", () => {
    console.log("Warehouse running on port 4000");
});