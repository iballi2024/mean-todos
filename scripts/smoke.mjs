// A smoke test: after starting (or deploying) the app, check that the important
// things really work, from the outside, like a browser would.
//
//   npm run smoke -- http://localhost:8080
//   npm run smoke -- https://todos.example.com
//
// It creates ONE throwaway account (smoke_<random>) with one todo, which it
// deletes again. The account stays: an admin can delete it on the Admin page.
// Exit code 0 = everything passed, 1 = something failed (handy in a deploy script).

const base = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https?:\/\/[^/]+$/.test(base)) {
    console.error("Usage: npm run smoke -- http://localhost:8080   (the app's address, no path)");
    process.exit(2);
}

let failures = 0;
function check(what, ok, detail = "") {
    console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail && !ok ? `  (${detail})` : ""}`);
    if (!ok) failures++;
}

// fetch, with the browser's habits: same Origin header, and our cookie
let cookie = "";
async function request(method, path, { body, origin = base, sendCookie = true } = {}) {
    const headers = { Origin: origin, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (sendCookie && cookie) headers.Cookie = cookie;
    let res;
    try {
        res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body), redirect: "manual" });
    } catch (error) {
        // Nothing answered (not running, wrong address, refused): every check on it fails
        return { status: 0, headers: new Headers(), text: String(error.cause?.code || error.message), json: null, setCookie: [] };
    }
    const setCookie = res.headers.getSetCookie();
    const text = await res.text();
    let json = null;
    try {
        json = JSON.parse(text);
    } catch {
        // not JSON (a page or a file)
    }
    return { status: res.status, headers: res.headers, text, json, setCookie };
}

const https = base.startsWith("https:");

// ----- 1. The page -----
const home = await request("GET", "/");
check("GET / is the app's page", home.status === 200 && /<app-root/.test(home.text), `status ${home.status}`);
const csp = home.headers.get("content-security-policy") || "";
check("Content-Security-Policy with script hashes", /script-src 'self' 'sha256-/.test(csp), csp.slice(0, 80));
check("frame-ancestors 'none' (no clickjacking)", csp.includes("frame-ancestors 'none'"));
check("X-Content-Type-Options: nosniff", home.headers.get("x-content-type-options") === "nosniff");
check("no X-Powered-By", home.status === 200 && !home.headers.get("x-powered-by"));
check("no CORS headers", home.status === 200 && !home.headers.get("access-control-allow-origin"));
check("index.html is never cached", home.headers.get("cache-control") === "no-cache");
if (https) {
    check("Strict-Transport-Security", /max-age=\d+/.test(home.headers.get("strict-transport-security") || ""));
}

const deepLink = await request("GET", "/todos");
check("a deep link (/todos) gets the page too", deepLink.status === 200 && deepLink.text === home.text);

const mainJs = home.text.match(/main-[A-Z0-9]{8}\.js/)?.[0];
const js = mainJs ? await request("GET", "/" + mainJs) : { status: 0, headers: new Headers() };
check(`${mainJs || "main-….js"} is JavaScript, cached for a year`, js.status === 200 && /immutable/.test(js.headers.get("cache-control") || ""));

const missing = await request("GET", "/main-NOPE0000.js");
check("a missing file is a 404, not the page", missing.status === 404);
const dotfile = await request("GET", "/.env");
check("/.env is not served", dotfile.status === 404 && !/JWT_SECRET/.test(dotfile.text));

// ----- 2. The API -----
const health = await request("GET", "/api/health");
check("GET /api/health: API and database up", health.status === 200 && health.json?.status === "ok", health.text);
const unknown = await request("GET", "/api/nope");
check("unknown /api route: JSON 404", unknown.status === 404 && Boolean(unknown.json?.error));

const user = { username: `smoke_${Math.random().toString(36).slice(2, 10)}`, password: `Smoke-${Math.random()}` };
const registered = await request("POST", "/api/auth/register", { body: user });
check(`sign up (${user.username})`, registered.status === 201, registered.text);

const login = await request("POST", "/api/auth/login", { body: user });
const loginCookie = login.setCookie.find((c) => c.startsWith("token=")) || "";
check("log in", login.status === 200, login.text);
check("login cookie is HttpOnly", /;\s*HttpOnly/i.test(loginCookie));
check("login cookie is SameSite=Strict", /;\s*SameSite=Strict/i.test(loginCookie));
if (https) check("login cookie is Secure (https only)", /;\s*Secure/i.test(loginCookie));
cookie = loginCookie.split(";")[0];

const me = await request("GET", "/api/auth/me");
check("the cookie logs us in (GET /api/auth/me)", me.status === 200 && me.json?.user?.username === user.username);

const created = await request("POST", "/api/todos", { body: { title: "smoke test" } });
check("add a todo", created.status === 201, created.text);
const list = await request("GET", "/api/todos");
check("list my todos", list.status === 200 && list.json?.count === 1);

const forged = await request("POST", "/api/todos", { body: { title: "from evil" }, origin: "https://evil.example" });
check("a change from another site is refused (CSRF)", forged.status === 403, `status ${forged.status}`);

const admin = await request("GET", "/api/admin/users");
check("an ordinary user can't use the admin API", admin.status === 403);

if (created.json?.id) {
    const removed = await request("DELETE", `/api/todos/${encodeURIComponent(created.json.id)}`);
    check("delete the todo", removed.status === 204);
}

const oldCookie = cookie;
const logout = await request("POST", "/api/auth/logout");
check("log out", logout.status === 200);
cookie = oldCookie;
const after = await request("GET", "/api/auth/me");
check("the old cookie no longer works", after.status === 401);

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
process.exitCode = failures === 0 ? 0 : 1;
