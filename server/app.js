// BUILDS the app, but doesn't start it. server.js connects to MongoDB and
// starts it; the tests do the same with their own database and a spare port.
//
// Changed from the MongoDB mini-project:
//   - no CORS (one origin: see middleware/security.js)
//   - everything API-only (body parsing, cookies, Origin check, rate limit) is under /api
//   - in production, the built Angular app is served too (client.js)
const express = require("express");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");
const config = require("./config");
const { databaseIsConnected } = require("./db");
const { securityHeaders, checkOrigin, apiLimiter } = require("./middleware/security");
const { notFound, errorHandler } = require("./middleware/errors");
const { loadClient, serveClient } = require("./client");
const authRoutes = require("./routes/auth");
const todoRoutes = require("./routes/todos");
const adminRoutes = require("./routes/admin");

const client = config.clientDist ? loadClient(config.clientDist) : null;

const app = express();

if (config.trustProxy > 0) app.set("trust proxy", config.trustProxy);

// ----- 1. Security headers, on everything (pages AND API answers) -----
app.use(securityHeaders(client ? client.scriptHashes : []));

// ----- 2. Logging, quiet while the tests run -----
if (!config.isTest) {
    app.use((req, res, next) => {
        const start = Date.now();
        res.on("finish", () => {
            console.log(`${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - start}ms)`);
        });
        next();
    });
}

// ----- 3. The API -----
const api = express.Router();
api.use(apiLimiter); // API calls only: loading the page's files doesn't count
api.use(express.json({ limit: "10kb" }));
api.use(cookieParser());
api.use(checkOrigin);

// A public check that the API AND its database are up (MongoDB lesson 07)
api.get("/health", async (req, res) => {
    let up = false;
    if (databaseIsConnected()) {
        try {
            await mongoose.connection.db.admin().ping({ maxTimeMS: 1000 });
            up = true;
        } catch {
            // still down
        }
    }
    res.status(up ? 200 : 503).json({ status: up ? "ok" : "unavailable" });
});

api.use("/auth", authRoutes);
api.use("/todos", todoRoutes);
api.use("/admin", adminRoutes);
api.use(notFound); // an unknown /api/... is a JSON 404, never the Angular page

app.use("/api", api);

// ----- 4. The Angular app (production) -----
if (client) app.use(serveClient(config.clientDist, client.indexHtml));

// ----- 5. Nothing matched, or something went wrong -----
app.use(notFound);
app.use(errorHandler);

module.exports = app;
