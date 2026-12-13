
const express = require("express");

const app = express();

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        service: "hookrelay"
    });
});

app.listen(3000, "127.0.0.1", () => {
    console.log("HookRelay server running on port 3000");
});
