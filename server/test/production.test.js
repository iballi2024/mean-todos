// Tests for what's NEW in the final project: serving the Angular app from the
// API's server (one origin), its security headers, and production settings.
// Run (from the app folder):  npm run test:server
//
// No database is needed: these requests never reach MongoDB. A small fake
// "built app" is made in a temporary folder, shaped like Angular's output.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");

const sha256 = (text) => "sha256-" + crypto.createHash("sha256").update(text, "utf8").digest("base64");

// ----- The fake build -----
const LOADER = "var s=document.createElement('script');s.src='main-ABCD1234.js';s.type='module';document.body.appendChild(s);";
const INDEX_HTML = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="script-src 'strict-dynamic' '${sha256(LOADER)}' https: 'unsafe-inline';object-src 'none';base-uri 'self';">
<title>Todos</title></head><body><app-root></app-root><script>${LOADER}</script></body></html>`;

const dist = fs.mkdtempSync(path.join(os.tmpdir(), "mean-final-dist-"));
fs.writeFileSync(path.join(dist, "index.html"), INDEX_HTML);
fs.writeFileSync(path.join(dist, "main-ABCD1234.js"), "console.log('app');");
fs.writeFileSync(path.join(dist, "favicon.ico"), "icon");
fs.writeFileSync(path.join(dist, ".env"), "JWT_SECRET=do-not-serve-me");

// Settings must be in place BEFORE config.js is loaded
process.env.NODE_ENV = "test";
process.env.CLIENT_DIST = dist;
const app = require("../app");
const { loadClient } = require("../client");

let server;
let port;

before(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, resolve);
    });
    port = server.address().port;
});

after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(dist, { recursive: true, force: true });
});

// node:http, not fetch: fetch would tidy "/../" away before sending it
function get(rawPath, method = "GET") {
    return new Promise((resolve, reject) => {
        const req = http.request({ port, path: rawPath, method }, (res) => {
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
        });
        req.on("error", reject);
        req.end();
    });
}

describe("1. Serving the Angular app", () => {
    it("every page URL gets index.html, never cached, and the Angular router decides", async () => {
        for (const page of ["/", "/todos", "/account", "/admin", "/no/such/page"]) {
            const res = await get(page);
            assert.equal(res.status, 200, page);
            assert.match(res.headers["content-type"], /^text\/html/, page);
            assert.equal(res.headers["cache-control"], "no-cache", page);
            assert.equal(res.body, INDEX_HTML, page);
        }
    });

    it("hashed files are served as they are, cacheable for a year", async () => {
        const res = await get("/main-ABCD1234.js");
        assert.equal(res.status, 200);
        assert.match(res.headers["content-type"], /^(text|application)\/javascript/);
        assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
        const icon = await get("/favicon.ico");
        assert.equal(icon.headers["cache-control"], "no-cache"); // no hash in its name
    });

    it("a missing FILE is a 404, not the page pretending to be JavaScript", async () => {
        const res = await get("/main-NOPE9999.js");
        assert.equal(res.status, 404);
        assert.match(res.headers["content-type"], /json/);
        assert.notEqual(res.body, INDEX_HTML);
    });

    it("an unknown /api/... is the API's JSON 404, never the page", async () => {
        for (const url of ["/api/nope", "/api", "/api/todos-but-not"]) {
            const res = await get(url);
            assert.equal(res.status, 404, url);
            assert.match(res.headers["content-type"], /json/, url);
            assert.ok(JSON.parse(res.body).error, url);
        }
    });

    it("only GET and HEAD get the page", async () => {
        assert.equal((await get("/todos", "HEAD")).status, 200);
        assert.equal((await get("/todos", "POST")).status, 404);
        assert.equal((await get("/todos", "DELETE")).status, 404);
    });

    it("nothing outside the build folder, and no dotfiles", async () => {
        for (const sneaky of [
            "/../package.json",
            "/..%2fpackage.json",
            "/..%2f..%2fserver%2fconfig.js",
            "/%2e%2e/%2e%2e/server/config.js",
            "/..%5c..%5cpackage.json",
            "/.env",
            "/%2eenv",
            "/%2e%2e%2fpackage",
            "/todos%2f..%2f.env",
            "/bad%E0%A4%A",
        ]) {
            const res = await get(sneaky);
            assert.notEqual(res.status, 200, sneaky);
            assert.doesNotMatch(res.body, /JWT_SECRET|"workspaces"|process\.env/, sneaky);
        }
    });
});

describe("2. Security headers on the app", () => {
    it("script-src allows our inline loader by its hash, and nothing else inline", async () => {
        const csp = (await get("/")).headers["content-security-policy"];
        const scriptSrc = csp.split(";").find((part) => part.startsWith("script-src "));
        assert.equal(scriptSrc, `script-src 'self' '${sha256(LOADER)}'`);
        assert.match(csp, /script-src-attr 'none'/); // onclick="..." and friends: never
        assert.match(csp, /frame-ancestors 'none'/);
        assert.match(csp, /object-src 'none'/);
        assert.doesNotMatch(csp, /upgrade-insecure-requests/); // APP_ORIGINS is http://localhost here
    });

    it("the server's hashes are exactly the ones in the page's own <meta> policy", () => {
        const meta = INDEX_HTML.match(/content="(script-src[^"]*)"/)[1];
        const metaHashes = meta.match(/sha256-[A-Za-z0-9+/=]+/g);
        assert.deepEqual(loadClient(dist).scriptHashes, metaHashes);
    });

    it("the API's answers get the same headers, and no CORS", async () => {
        const res = await get("/api/nope");
        assert.ok(res.headers["content-security-policy"]);
        assert.equal(res.headers["x-content-type-options"], "nosniff");
        assert.equal(res.headers["x-frame-options"], "DENY");
        assert.equal(res.headers["referrer-policy"], "no-referrer");
        assert.equal(res.headers["access-control-allow-origin"], undefined);
        assert.equal(res.headers["x-powered-by"], undefined);
    });

    it("loading the page doesn't use up the API's rate limit", async () => {
        const page = await get("/todos");
        const apiCall = await get("/api/nope");
        assert.equal(page.headers.ratelimit, undefined);
        assert.ok(apiCall.headers.ratelimit);
    });
});

describe("3. The REAL Angular build (after npm run build)", () => {
    const realDist = path.join(__dirname, "..", "..", "client", "dist", "browser");
    const built = fs.existsSync(path.join(realDist, "index.html"));

    it("the server's hashes match the ones autoCsp wrote", { skip: !built && "run npm run build first" }, () => {
        const html = fs.readFileSync(path.join(realDist, "index.html"), "utf8");
        const metaHashes = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1].match(/sha256-[A-Za-z0-9+/=]+/g);
        const ours = loadClient(realDist).scriptHashes;
        assert.ok(ours.length > 0);
        assert.deepEqual([...ours].sort(), [...metaHashes].sort());
        assert.doesNotMatch(html, /\son[a-z]+="/); // no onload="..." attributes left for script-src-attr to block
    });
});

describe("4. Production settings: wrong ones stop the server at once", () => {
    const configFile = path.join(__dirname, "..", "config.js");

    async function startConfig(settings) {
        const env = { ...process.env };
        for (const key of ["NODE_ENV", "JWT_SECRET", "APP_ORIGINS", "CLIENT_DIST", "PORT", "DB_NAME"]) delete env[key];
        try {
            await promisify(execFile)(process.execPath, ["-e", `require(${JSON.stringify(configFile)})`], {
                env: { ...env, ...settings },
            });
            return { ok: true, message: "" };
        } catch (error) {
            return { ok: false, message: error.stderr.trim() };
        }
    }

    const GOOD = {
        NODE_ENV: "production",
        JWT_SECRET: "x".repeat(48),
        APP_ORIGINS: "https://todos.example.com",
        CLIENT_DIST: dist,
    };

    it("good settings: starts", async () => {
        assert.deepEqual(await startConfig(GOOD), { ok: true, message: "" });
    });

    for (const [what, change, message] of [
        ["no JWT_SECRET", { JWT_SECRET: undefined }, "JWT_SECRET is not set"],
        ["a short JWT_SECRET", { JWT_SECRET: "too-short" }, "at least 32 characters"],
        ["the public demo secret", { JWT_SECRET: "demo-only-secret-do-not-use-in-production-0123456789" }, "demo secret"],
        ["no APP_ORIGINS", { APP_ORIGINS: undefined }, "APP_ORIGINS is not set"],
        ["APP_ORIGINS on plain http", { APP_ORIGINS: "http://todos.example.com" }, "must use https"],
        ["APP_ORIGINS with a path", { APP_ORIGINS: "https://todos.example.com/" }, 'should be written "https://todos.example.com"'],
        ["APP_ORIGINS as *", { APP_ORIGINS: "*" }, "is not an address"],
        ["no built app", { CLIENT_DIST: path.join(dist, "nope") }, "npm run build"],
    ]) {
        it(`${what}: refuses to start`, async () => {
            const settings = { ...GOOD, ...change };
            for (const key of Object.keys(settings)) if (settings[key] === undefined) delete settings[key];
            const result = await startConfig(settings);
            assert.equal(result.ok, false);
            assert.match(result.message, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
        });
    }

    it("http://localhost is fine in production, for trying it on your own computer", async () => {
        assert.equal((await startConfig({ ...GOOD, APP_ORIGINS: "http://localhost:8080" })).ok, true);
    });
});
