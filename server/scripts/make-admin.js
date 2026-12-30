// Makes an existing user an admin.
// Run (from the app folder):  npm run make-admin -- ada
// In production, run it where the server runs, with the same settings (MONGODB_URI...).
//
// In Express lesson 08, the FIRST user to register became admin. With a real
// database that's two problems:
//   1. A race: two sign-ups at the same moment can BOTH see "no users yet".
//   2. On a fresh deploy, whoever finds the site first owns it.
// So every sign-up is a plain "user", and the first admin is made here, by
// someone who can already run commands on the server.
const config = require("../config");
const { connectDatabase, disconnectDatabase } = require("../db");
const { User } = require("../models/user");

async function main() {
    const username = process.argv[2];
    if (!username) {
        console.error("Usage: npm run make-admin -- <username>");
        process.exitCode = 1;
        return;
    }

    await connectDatabase({ uri: config.mongodbUri, dbName: config.dbName, isProduction: config.isProduction });
    try {
        const result = await User.updateOne(
            { username: String(username).toLowerCase() },
            // New role, AND a new token version: tokens issued before the change
            // stop working, so the user logs in again and gets a fresh one
            { $set: { role: "admin" }, $inc: { tokenVersion: 1 } },
        );
        if (result.matchedCount === 0) {
            console.error(`No user called "${username}" in the "${config.dbName}" database. Register first.`);
            process.exitCode = 1;
        } else {
            console.log(`"${username}" is now an admin. They need to log in again.`);
        }
    } finally {
        await disconnectDatabase();
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
