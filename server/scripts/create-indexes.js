// Builds the database indexes the models declare (MongoDB lesson 04), on purpose.
// Run (from the app folder):  npm run db:indexes
//
// In development, Mongoose builds indexes by itself when the server starts.
// In production that's switched off (autoIndex: false, in db.js): building an
// index on a big collection is slow work you want to start deliberately, once,
// as a step of each deploy, not by surprise every time a server restarts.
// server.js refuses to start in production until the unique username index exists.
const config = require("../config");
const { connectDatabase, disconnectDatabase } = require("../db");
const { User } = require("../models/user");
const { Todo } = require("../models/todo");

async function main() {
    await connectDatabase({ uri: config.mongodbUri, dbName: config.dbName, isProduction: config.isProduction });
    try {
        for (const Model of [User, Todo]) {
            // createIndexes(): builds the missing ones, and never drops anything
            await Model.createIndexes();
            const names = (await Model.collection.indexes()).map((index) => index.name);
            console.log(`${Model.collection.collectionName}: ${names.join(", ")}`);
        }
        console.log(`Indexes ready in "${config.dbName}".`);
    } finally {
        await disconnectDatabase();
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
