// Serving the BUILT Angular app (client/dist/browser) from this server, so the
// app and the API share one origin. Used in production; development uses
// Angular's dev server instead.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

// Read index.html once, at start-up, and work out the sha256 hash of each
// inline <script>. securityHeaders() puts them in the Content-Security-Policy,
// so the browser runs those scripts and no others. (They're the same hashes
// Angular's autoCsp writes into the page's own <meta> policy: a test checks.)
function loadClient(dir) {
    const indexHtml = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    const scriptHashes = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
        ([, code]) => "sha256-" + crypto.createHash("sha256").update(code, "utf8").digest("base64"),
    );
    return { indexHtml, scriptHashes };
}

// File names with a content hash (main-IFNZZZQ5.js) never change: a new build
// gives new names. So browsers may keep them for a year. index.html must always
// be checked again, or users would keep loading last week's app.
const HASHED_FILE = /-[A-Z0-9]{8}\.(js|css)$/;

function serveClient(dir, indexHtml) {
    const router = express.Router();

    // 1. Real files: main-….js, styles-….css, favicon.ico, …
    //    express.static refuses paths that leave the folder (../), and ignores
    //    dotfiles (.env and friends) by default.
    router.use(
        express.static(dir, {
            index: false, // "/" is handled by 2, like every page
            redirect: false,
            setHeaders(res, file) {
                if (HASHED_FILE.test(file)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
                else res.setHeader("Cache-Control", "no-cache");
            },
        }),
    );

    // 2. Pages: /, /todos, /account, /admin, /anything-else → index.html, and the
    //    Angular router decides (it has its own "not found" page).
    //    Only for GET/HEAD, and only for paths that don't look like a FILE:
    //    a missing /main-NOPE.js must be a 404, not a web page pretending to be JavaScript.
    //    Nor for dotfiles: path.extname("/.env") is "" (Node counts ".env" as a name
    //    with no extension), so without the second check /.env would get the page.
    //    Both checks look at the DECODED path: req.path keeps %2e as it is, and
    //    "/%2eenv" is "/.env" once decoded.
    router.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        let decoded;
        try {
            decoded = decodeURIComponent(req.path);
        } catch {
            return next(); // broken %-encoding: not a page of ours
        }
        if (path.posix.extname(decoded) !== "") return next();
        if (decoded.split(/[/\\]/).some((segment) => segment.startsWith("."))) return next();
        res.setHeader("Cache-Control", "no-cache");
        res.type("html").send(indexHtml);
    });

    return router;
}

module.exports = { loadClient, serveClient };
