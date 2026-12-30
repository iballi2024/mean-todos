// STARTS the server: connect to MongoDB first, then listen (MongoDB lesson 07).
// Run (from the app folder):
//   npm run dev:api        development, restarts on changes (the app: npm run dev:client)
//   npm start              production (settings from the environment)
//   npm run start:local    production on your computer, settings from .env.production
const config = require("./config"); // stops here with a clear message if a setting is wrong
const app = require("./app");
const { connectDatabase, disconnectDatabase } = require("./db");
const { User } = require("./models/user");
const { Todo } = require("./models/todo");

if (config.usingDemoSecret) console.warn("Warning: using the demo JWT secret. Set JWT_SECRET in .env for real use.");

// The unique username index is what stops two accounts with one name. Starting
// without it would accept duplicates silently, so in production: no index, no start.
async function requireIndexes() {
    const indexes = await User.collection.indexes().catch(() => []);
    if (!indexes.some((index) => index.unique && index.key.username === 1)) {
        console.error('The users collection has no unique username index. Run "npm run db:indexes" first.');
        await disconnectDatabase();
        process.exit(1);
    }
}

async function start() {
    try {
        await connectDatabase({ uri: config.mongodbUri, dbName: config.dbName, isProduction: config.isProduction });
    } catch (error) {
        console.error(`Could not connect to MongoDB (${error.message}). Not starting.`);
        process.exit(1);
    }
    // The unique username index is what stops duplicate accounts. Make sure it
    // EXISTS before taking sign-ups: init() fails loudly if it can't be built.
    // In production, autoIndex is off: "npm run db:indexes" builds them, once, as a
    // deploy step. Here we only CHECK they exist, and refuse to start if not.
    if (config.isProduction) await requireIndexes();
    else await Promise.all([User.init(), Todo.init()]);
    console.log(`Connected to MongoDB, database "${config.dbName}"`);

    const server = app.listen(config.port, () => {
        console.log(`Listening on port ${config.port}${config.isProduction ? " (production)" : ""}`);
        console.log(config.clientDist ? `Serving the app from ${config.clientDist}` : `API only, at http://localhost:${config.port}/api`);
        console.log(`App origins allowed to make changes: ${config.appOrigins.join(", ")}`);
    });

    // ----- Shutting down gracefully -----
    // Stop taking requests, let running ones finish, THEN close the database.
    function shutDown(signal) {
        console.log(`\n${signal} received: finishing open requests, then stopping.`);
        setTimeout(() => process.exit(1), 10_000).unref(); // if something hangs, don't wait forever
        server.close(async () => {
            await disconnectDatabase();
            console.log("Stopped cleanly.");
            process.exit(0);
        });
    }
    process.on("SIGINT", () => shutDown("SIGINT"));
    process.on("SIGTERM", () => shutDown("SIGTERM"));
}

start();
