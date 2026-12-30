// Automated tests for the whole API, against a real MongoDB in its own database.
// Run (from the app folder):  npm run test:server
//
// Sections 1 to 5 and 7 are Express lesson 08's tests, adapted to MongoDB ids.
// Section 6 is new: what changes when the data lives in a database.
process.env.NODE_ENV = "test"; // quiet logs, the test database; must be set BEFORE loading the app

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const mongoose = require("mongoose");
const config = require("../config");
const app = require("../app");
const { connectDatabase, disconnectDatabase } = require("../db");
const { User } = require("../models/user");
const { Todo } = require("../models/todo");

const { appOrigins } = config;
let server;
let base;

before(async () => {
    assert.equal(config.dbName, "mean-todos-test"); // never run tests against real data
    await connectDatabase({ uri: config.mongodbUri, dbName: config.dbName, isProduction: false });
    await User.deleteMany({});
    await Todo.deleteMany({});
    await Promise.all([User.syncIndexes(), Todo.syncIndexes()]); // the unique username index must exist
    await new Promise((resolve) => {
        server = app.listen(0, resolve); // any free port
    });
    base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
    server.closeAllConnections();
    server.close();
    await mongoose.connection.db.dropDatabase(); // only mean-todos-test
    await disconnectDatabase();
});

// One request. Returns { status, body, headers }.
async function api(method, path, { body, token, origin, contentType = "application/json" } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = contentType;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (origin) headers.Origin = origin;

    const response = await fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

const ADA = { username: "ada", password: "correct-horse-battery" };
const BOB = { username: "bob", password: "bobs-secure-pass" };
const tokens = {};
const ids = {};
const someOtherId = () => String(new mongoose.Types.ObjectId());

describe("1. Accounts", () => {
    it("registers everyone as a plain user", async () => {
        const ada = await api("POST", "/auth/register", { body: ADA });
        const bob = await api("POST", "/auth/register", { body: BOB });
        assert.equal(ada.status, 201);
        assert.equal(ada.body.user.role, "user"); // no "first user is admin" any more: see section 7
        assert.equal(bob.body.user.role, "user");
        assert.match(ada.body.user.id, /^[0-9a-f]{24}$/); // a MongoDB ObjectId now
    });

    it("makes an admin with the make-admin script", async () => {
        const script = path.join(__dirname, "..", "scripts", "make-admin.js");
        const { stdout } = await promisify(execFile)(process.execPath, [script, "ada"], { env: { ...process.env, NODE_ENV: "test" } });
        assert.match(stdout, /"ada" is now an admin/);
        assert.equal((await User.findOne({ username: "ada" }).lean()).role, "admin");
    });

    it("never sends a password or hash back", async () => {
        const res = await api("POST", "/auth/register", { body: { username: "carl", password: "carls-password" } });
        assert.equal(res.body.user.passwordHash, undefined);
        assert.equal(res.body.user.password, undefined);
        assert.equal(res.body.user.tokenVersion, undefined);
    });

    it("refuses a taken username, whatever its case", async () => {
        const res = await api("POST", "/auth/register", { body: { ...BOB, username: "BOB" } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error.message, "That username is taken");
    });

    it("refuses weak or oversized passwords", async () => {
        const short = await api("POST", "/auth/register", { body: { username: "dan", password: "short" } });
        const tooLong = await api("POST", "/auth/register", { body: { username: "dan", password: "é".repeat(40) } });
        assert.equal(short.status, 400);
        assert.equal(tooLong.status, 400); // 80 bytes: over bcrypt's 72-byte limit
    });

    it("logs in with the right password and sets an httpOnly cookie", async () => {
        const ada = await api("POST", "/auth/login", { body: ADA });
        const bob = await api("POST", "/auth/login", { body: { ...BOB, username: "Bob" } }); // any case
        assert.equal(ada.status, 200);
        assert.equal(bob.status, 200);
        assert.equal(ada.body.user.role, "admin");
        assert.match(ada.headers.get("set-cookie"), /HttpOnly/);
        assert.match(ada.headers.get("set-cookie"), /SameSite=Strict/);
        tokens.ada = ada.body.token;
        tokens.bob = bob.body.token;
    });

    it("gives the same answer for a wrong password and an unknown user", async () => {
        const wrong = await api("POST", "/auth/login", { body: { ...ADA, password: "not-her-password" } });
        const unknown = await api("POST", "/auth/login", { body: { username: "nobody", password: "whatever-pass" } });
        assert.equal(wrong.status, 401);
        assert.deepEqual(wrong.body, unknown.body);
    });

    it("needs a valid token for /me", async () => {
        assert.equal((await api("GET", "/auth/me")).status, 401);
        assert.equal((await api("GET", "/auth/me", { token: "not-a-jwt" })).status, 401);
        const me = await api("GET", "/auth/me", { token: tokens.bob });
        assert.equal(me.body.user.username, "bob");
    });
});

describe("2. Todos: CRUD", () => {
    it("creates a todo with 201, a Location header and the server's defaults", async () => {
        const res = await api("POST", "/todos", { token: tokens.bob, body: { title: "  Buy milk  " } });
        assert.equal(res.status, 201);
        assert.equal(res.headers.get("location"), `/api/todos/${res.body.id}`);
        assert.equal(res.body.title, "Buy milk"); // trimmed
        assert.equal(res.body.completed, false);
        ids.bobsFirst = res.body.id;
    });

    it("rejects fields the client isn't allowed to set (mass assignment)", async () => {
        const res = await api("POST", "/todos", {
            token: tokens.bob,
            body: { title: "Sneaky", owner: someOtherId(), completed: true },
        });
        assert.equal(res.status, 400);
    });

    it("lists only your own todos, with paging", async () => {
        await api("POST", "/todos", { token: tokens.bob, body: { title: "Walk the dog" } });
        const ada = await api("POST", "/todos", { token: tokens.ada, body: { title: "Ada's secret plan" } });
        ids.adas = ada.body.id;

        const page1 = await api("GET", "/todos?limit=1", { token: tokens.bob });
        assert.equal(page1.body.count, 2); // bob's two, not ada's
        assert.equal(page1.body.pages, 2);
        assert.equal(page1.body.data.length, 1);
        assert.equal(page1.body.data[0].title, "Walk the dog"); // newest first
        const page2 = await api("GET", "/todos?limit=1&page=2", { token: tokens.bob });
        assert.equal(page2.body.data[0].title, "Buy milk");
    });

    it("updates with PATCH (some fields) and PUT (all fields)", async () => {
        const patched = await api("PATCH", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: { completed: true } });
        assert.equal(patched.body.completed, true);
        assert.equal(patched.body.title, "Buy milk");

        const putMissing = await api("PUT", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: { title: "Only a title" } });
        assert.equal(putMissing.status, 400);

        const put = await api("PUT", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: { title: "Buy oat milk", completed: false } });
        assert.equal(put.status, 200);
        assert.equal(put.body.title, "Buy oat milk");
    });

    it("filters by ?completed", async () => {
        await api("PATCH", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: { completed: true } });
        const done = await api("GET", "/todos?completed=true", { token: tokens.bob });
        assert.equal(done.body.count, 1);
    });

    it("rejects bad input with 400, 404, 405 or 415", async () => {
        const cases = [
            [await api("PATCH", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: {} }), 400],
            [await api("PATCH", `/todos/${ids.bobsFirst}`, { token: tokens.bob, body: { completed: "yes" } }), 400],
            [await api("GET", "/todos/abc", { token: tokens.bob }), 404], // a bad id is "not found" now
            [await api("GET", "/todos?limit=1000", { token: tokens.bob }), 400],
            [await api("POST", "/todos", { token: tokens.bob, body: "title=Hi", contentType: "application/x-www-form-urlencoded" }), 415],
            [await api("POST", "/todos", { token: tokens.bob, body: "{broken" }), 400],
            [await api("DELETE", "/todos", { token: tokens.bob }), 405],
        ];
        for (const [res, expected] of cases) assert.equal(res.status, expected);
    });

    it("deletes with 204, then the todo is gone", async () => {
        const created = await api("POST", "/todos", { token: tokens.bob, body: { title: "Temporary" } });
        assert.equal((await api("DELETE", `/todos/${created.body.id}`, { token: tokens.bob })).status, 204);
        assert.equal((await api("GET", `/todos/${created.body.id}`, { token: tokens.bob })).status, 404);
    });
});

describe("3. Todos: ownership (IDOR)", () => {
    it("bob can't read ada's todo, even knowing its id", async () => {
        const res = await api("GET", `/todos/${ids.adas}`, { token: tokens.bob });
        assert.equal(res.status, 404); // 404, not 403: bob mustn't even learn it exists
    });

    it("bob can't change or delete ada's todo", async () => {
        const patch = await api("PATCH", `/todos/${ids.adas}`, { token: tokens.bob, body: { title: "Hacked" } });
        const put = await api("PUT", `/todos/${ids.adas}`, { token: tokens.bob, body: { title: "Hacked", completed: true } });
        const del = await api("DELETE", `/todos/${ids.adas}`, { token: tokens.bob });
        assert.deepEqual([patch.status, put.status, del.status], [404, 404, 404]);
    });

    it("ada's todo is untouched", async () => {
        const res = await api("GET", `/todos/${ids.adas}`, { token: tokens.ada });
        assert.equal(res.body.title, "Ada's secret plan");
    });

    it("someone else's todo looks exactly like one that doesn't exist", async () => {
        const others = await api("GET", `/todos/${ids.adas}`, { token: tokens.bob });
        const missing = await api("GET", `/todos/${someOtherId()}`, { token: tokens.bob });
        const malformed = await api("GET", "/todos/not-an-id", { token: tokens.bob });
        assert.deepEqual(others.body, missing.body);
        assert.deepEqual(others.body, malformed.body);
    });
});

describe("4. Admin", () => {
    it("refuses a normal user with 403", async () => {
        assert.equal((await api("GET", "/admin/users", { token: tokens.bob })).status, 403);
    });

    it("lists users with their todo counts, and no hashes", async () => {
        const res = await api("GET", "/admin/users", { token: tokens.ada });
        assert.equal(res.status, 200);
        const bob = res.body.data.find((u) => u.username === "bob");
        assert.equal(bob.todoCount, 2); // the temporary one was deleted, and the count went down
        assert.ok(res.body.data.every((u) => u.passwordHash === undefined && u.tokenVersion === undefined));
    });

    it("won't let an admin delete themselves", async () => {
        const me = await api("GET", "/auth/me", { token: tokens.ada });
        assert.equal((await api("DELETE", `/admin/users/${me.body.user.id}`, { token: tokens.ada })).status, 400);
    });

    it("deleting a user deletes their todos and cancels their token at once", async () => {
        const carl = await api("POST", "/auth/login", { body: { username: "carl", password: "carls-password" } });
        await api("POST", "/todos", { token: carl.body.token, body: { title: "Carl's todo" } });
        assert.equal((await api("DELETE", `/admin/users/${carl.body.user.id}`, { token: tokens.ada })).status, 204);
        assert.equal((await api("GET", "/auth/me", { token: carl.body.token })).status, 401);
        assert.equal(await Todo.countDocuments({ owner: carl.body.user.id }), 0);
        assert.equal((await api("DELETE", `/admin/users/${carl.body.user.id}`, { token: tokens.ada })).status, 404);
    });
});

describe("5. Security", () => {
    it("sends helmet's headers and hides X-Powered-By", async () => {
        const res = await api("GET", "/health");
        assert.equal(res.status, 200);
        assert.ok(res.headers.get("content-security-policy"));
        assert.equal(res.headers.get("x-content-type-options"), "nosniff");
        assert.equal(res.headers.get("x-powered-by"), null);
    });

    it("sends no CORS headers at all: one origin, so no other site may read our answers", async () => {
        for (const origin of [appOrigins[0], "http://evil.example"]) {
            const preflight = await fetch(`${base}/todos`, {
                method: "OPTIONS",
                headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
            });
            const read = await api("GET", "/health", { origin });
            for (const res of [preflight, read]) {
                assert.equal(res.headers.get("access-control-allow-origin"), null, origin);
                assert.equal(res.headers.get("access-control-allow-credentials"), null, origin);
            }
        }
    });

    it("refuses changes from another website (CSRF)", async () => {
        const res = await api("POST", "/todos", { token: tokens.bob, origin: "http://evil.example", body: { title: "From evil" } });
        assert.equal(res.status, 403);
        const ours = await api("POST", "/todos", { token: tokens.bob, origin: appOrigins[0], body: { title: "From us" } });
        assert.equal(ours.status, 201);
    });

    it("logout cancels the token, not just the cookie", async () => {
        const login = await api("POST", "/auth/login", { body: BOB });
        const token = login.body.token;
        assert.equal((await api("POST", "/auth/logout", { token })).status, 200);
        assert.equal((await api("GET", "/auth/me", { token })).status, 401);
        tokens.bob = (await api("POST", "/auth/login", { body: BOB })).body.token;
    });

    it("changing the password logs out other sessions, but not this one", async () => {
        const otherDevice = (await api("POST", "/auth/login", { body: BOB })).body.token;
        const changed = await api("POST", "/auth/change-password", {
            token: tokens.bob,
            body: { currentPassword: BOB.password, newPassword: "bobs-new-password" },
        });
        assert.equal(changed.status, 200);
        assert.equal((await api("GET", "/auth/me", { token: otherDevice })).status, 401);
        assert.equal((await api("GET", "/auth/me", { token: changed.body.token })).status, 200);
        tokens.bob = changed.body.token;
        BOB.password = "bobs-new-password";
    });

    it("answers unknown routes with the usual error shape", async () => {
        const res = await api("GET", "/nope");
        assert.equal(res.status, 404);
        assert.ok(res.body.error.message);
    });
});

describe("6. MongoDB: what the database changes", () => {
    it("20 sign-ups for the same name at once: exactly one account", async () => {
        const statuses = await Promise.all(
            Array.from({ length: 20 }, () => api("POST", "/auth/register", { body: { username: "racer", password: "racer-password" } }).then((r) => r.status)),
        );
        assert.equal(statuses.filter((s) => s === 201).length, 1);
        assert.equal(statuses.filter((s) => s === 409).length, 19);
        assert.equal(await User.countDocuments({ username: "racer" }), 1);
    });

    it("the 100-todo limit holds, even with 10 requests at once", async () => {
        const racer = (await api("POST", "/auth/login", { body: { username: "racer", password: "racer-password" } })).body;
        // Give racer 98 todos directly, then try 10 more at the same moment
        await Todo.insertMany(Array.from({ length: 98 }, (_, i) => ({ owner: racer.user.id, title: `todo ${i}` })));
        await User.updateOne({ _id: racer.user.id }, { $set: { todoCount: 98 } });

        const statuses = await Promise.all(
            Array.from({ length: 10 }, (_, i) => api("POST", "/todos", { token: racer.token, body: { title: `extra ${i}` } }).then((r) => r.status)),
        );
        assert.equal(statuses.filter((s) => s === 201).length, 2);
        assert.equal(statuses.filter((s) => s === 403).length, 8);
        assert.equal(await Todo.countDocuments({ owner: racer.user.id }), 100);
    });

    it("refuses operator injection at login", async () => {
        const res = await api("POST", "/auth/login", { body: { username: { $ne: null }, password: "anything" } });
        assert.equal(res.status, 400);
    });

    it("a token for a user that was promoted must be renewed", async () => {
        // make-admin bumps tokenVersion, so the role in an old session can't be stale
        const before = (await api("POST", "/auth/login", { body: BOB })).body.token;
        await User.updateOne({ username: "bob" }, { $set: { role: "admin" }, $inc: { tokenVersion: 1 } });
        assert.equal((await api("GET", "/auth/me", { token: before })).status, 401);
        await User.updateOne({ username: "bob" }, { $set: { role: "user" } });
        tokens.bob = (await api("POST", "/auth/login", { body: BOB })).body.token;
    });

    it("keeps the data: it's still there after the app stops using it", async () => {
        const stored = await Todo.findById(ids.adas).lean();
        assert.equal(stored.title, "Ada's secret plan");
        assert.equal(String(stored.owner), (await User.findOne({ username: "ada" }).lean())._id.toString());
    });
});

// Last, because it blocks logins from this computer for a minute
describe("7. Rate limiting", () => {
    it("blocks password guessing with 429 and Retry-After", async () => {
        let blocked;
        for (let i = 0; i < 6 && !blocked; i++) {
            const res = await api("POST", "/auth/login", { body: { username: "ada", password: `guess-${i}` } });
            if (res.status === 429) blocked = res;
            else assert.equal(res.status, 401);
        }
        assert.ok(blocked, "expected a 429 within 6 failed logins");
        assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    });

    it("then refuses even the right password", async () => {
        assert.equal((await api("POST", "/auth/login", { body: ADA })).status, 429);
    });
});
