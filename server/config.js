// ALL settings, read from the environment and checked once, at start-up.
// Nothing else in the server reads process.env: it asks this file.
//
// Where the settings come from:
//   development   nothing needed. An optional .env (next to package.json) is read if it exists.
//   production    the real environment (your host's settings page, systemd, Docker...).
//                 To try production on your own computer:  npm run start:local
//                 (that reads .env.production: copy .env.production.example)
// A value already set in the environment always wins over a file.
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, ".."); // the app folder (where package.json is)

try {
    process.loadEnvFile(path.join(ROOT, ".env"));
} catch (error) {
    if (error.code !== "ENOENT") throw error;
}

const env = process.env;
const isProduction = env.NODE_ENV === "production";
const isTest = env.NODE_ENV === "test";

// A problem with the settings stops the server before it serves a single request,
// with one clear line saying what to fix
function fail(message) {
    console.error(`Configuration error: ${message}. See .env.production.example.`);
    process.exit(1);
}

// ---------- JWT secret ----------
const DEMO_SECRET = "demo-only-secret-do-not-use-in-production-0123456789";
let jwtSecret = env.JWT_SECRET;
const usingDemoSecret = !jwtSecret; // server.js warns about it (scripts don't need to)
if (!jwtSecret) {
    if (isProduction) fail("JWT_SECRET is not set");
    jwtSecret = DEMO_SECRET;
}
if (jwtSecret.length < 32) fail("JWT_SECRET must be at least 32 characters long");
if (isProduction && jwtSecret === DEMO_SECRET) fail("JWT_SECRET is the demo secret, which is public");

// ---------- Database ----------
const mongodbUri = env.MONGODB_URI || "mongodb://127.0.0.1:27017";
if (!/^mongodb(\+srv)?:\/\//.test(mongodbUri)) fail("MONGODB_URI must start with mongodb:// or mongodb+srv://");

// The tests use their own database, so they never touch the data you've been using
const dbName = env.DB_NAME || (isTest ? "mean-todos-test" : "mean-todos");
if (!/^[\w-]{1,60}$/.test(dbName)) fail("DB_NAME may only contain letters, numbers, - and _");

// ---------- Port ----------
const port = Number(env.PORT || 5100);
if (!Number.isInteger(port) || port < 1 || port > 65535) fail("PORT must be a number from 1 to 65535");

// ---------- The app's own address(es) ----------
// The browser sends an Origin header with every change (POST, PUT, PATCH, DELETE).
// checkOrigin (middleware/security.js) refuses any that isn't listed here: that's
// the CSRF defence. In development the browser is on Angular's dev server (4300),
// which forwards /api here. In production it's your real address, and must be set.
const appOrigins = (env.APP_ORIGINS || (isProduction ? "" : "http://localhost:4300"))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
if (appOrigins.length === 0) fail("APP_ORIGINS is not set (for example https://todos.example.com)");
for (const origin of appOrigins) {
    let url;
    try {
        url = new URL(origin);
    } catch {
        fail(`APP_ORIGINS: "${origin}" is not an address`);
    }
    // An origin is exactly scheme://host[:port]: no path, no trailing slash, no "*"
    if (url.origin !== origin) fail(`APP_ORIGINS: "${origin}" should be written "${url.origin}"`);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (isProduction && url.protocol !== "https:" && !local) fail(`APP_ORIGINS: "${origin}" must use https in production`);
}
// Is the app reached over HTTPS? Then the browser is told to upgrade any http:// link.
const usesHttps = appOrigins.every((origin) => origin.startsWith("https:"));

// ---------- Proxy ----------
// How many proxies sit in front of the app (Express lesson 07's "trust proxy"). 0 = none.
// Behind ONE reverse proxy or a platform's load balancer that adds X-Forwarded-For: 1.
const trustProxy = Number(env.TRUST_PROXY || 0);
if (!Number.isInteger(trustProxy) || trustProxy < 0) fail("TRUST_PROXY must be 0 or more");

// ---------- The Angular app ----------
// In production this server also serves the BUILT Angular app (npm run build).
// CLIENT_DIST can point elsewhere; the tests use it for a small fake app.
const clientDist = env.CLIENT_DIST
    ? path.resolve(env.CLIENT_DIST)
    : isProduction
      ? path.join(ROOT, "client", "dist", "browser")
      : null; // development: Angular's dev server shows the app
if (clientDist && !fs.existsSync(path.join(clientDist, "index.html"))) {
    fail(`there's no built app in ${clientDist}. Run "npm run build" first`);
}

module.exports = {
    isProduction,
    isTest,
    port,
    jwtSecret,
    usingDemoSecret,
    mongodbUri,
    dbName,
    appOrigins,
    usesHttps,
    trustProxy,
    clientDist,
    tokenLifetime: "15m",
    cookieMaxAgeMs: 15 * 60 * 1000,
    bcryptCost: isTest ? 4 : 12, // tests hash a lot of passwords; cost 12 would make them slow
    maxTodosPerUser: 100,
    queryTimeoutMs: 2000,
};
