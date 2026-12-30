// The database connection for the whole app: settings, connect, disconnect.
// Mongoose keeps ONE shared connection (lesson 03), so models can be used
// anywhere once connect() has finished.
const mongoose = require("mongoose");

// ----- Safer defaults, set once, before any model is used -----
mongoose.set("runValidators", true); //  lesson 03: validate updates, not just create/save
mongoose.set("sanitizeFilter", true); // lesson 06: operators inside filter values are treated as data
mongoose.set("strictQuery", "throw"); // lesson 06: an unknown field in a filter is an error, never dropped

let closing = false; // true while WE are closing the connection on purpose

async function connectDatabase({ uri, dbName, isProduction }) {
    await mongoose.connect(uri, {
        dbName,
        serverSelectionTimeoutMS: 5000, // give up after 5 s if MongoDB can't be reached
        autoIndex: !isProduction, //       lesson 04: build indexes on purpose in production
    });

    // From now on, log changes to the connection, so a lost database shows up in
    // the server's log. (Added AFTER connecting: a failed first connect isn't "lost".)
    mongoose.connection.on("disconnected", () => {
        if (!closing) console.warn("MongoDB: connection lost. Requests will get 503 until it's back.");
    });
    mongoose.connection.on("reconnected", () => console.log("MongoDB: reconnected"));
    mongoose.connection.on("error", (error) => console.error("MongoDB error:", error.message));
    return mongoose.connection;
}

async function disconnectDatabase() {
    closing = true;
    await mongoose.disconnect();
}

// For the health route: 1 means connected (0 disconnected, 2 connecting, 3 disconnecting)
function databaseIsConnected() {
    return mongoose.connection.readyState === 1;
}

module.exports = { connectDatabase, disconnectDatabase, databaseIsConnected };
