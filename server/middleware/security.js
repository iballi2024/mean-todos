// The security layer: plugged in by app.js, before any route.
// Changed from the MongoDB mini-project: this server now serves the Angular app
// too, so the headers must suit a web page, and CORS is gone (see 2).
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { appOrigins, usesHttps } = require("../config");
const { httpError } = require("./errors");

// ---------- 1. Security headers ----------
// helmet's defaults (no framing, nosniff, HSTS, no X-Powered-By, a strict CSP...),
// with the Content-Security-Policy adjusted for the Angular app:
//
//   script-src   'self' plus the hashes of the app's own inline scripts. The
//                production build (autoCsp) starts with a small inline loader
//                script. Without its hash here, the browser would refuse it, and
//                the page would stay blank. Every other inline script is refused.
//   frame-ancestors 'none'   nobody may show the app in a frame (clickjacking)
//   upgrade-insecure-requests  only when the app is on https
function securityHeaders(scriptHashes = []) {
    return helmet({
        contentSecurityPolicy: {
            directives: {
                scriptSrc: ["'self'", ...scriptHashes.map((hash) => `'${hash}'`)],
                frameAncestors: ["'none'"],
                upgradeInsecureRequests: usesHttps ? [] : null,
            },
        },
        xFrameOptions: { action: "deny" }, // the old header for the same rule, for old browsers
        referrerPolicy: { policy: "no-referrer" },
    });
}

// ---------- 2. No CORS ----------
// The app and the API share ONE origin: in development the Angular dev server
// forwards /api here, and in production this server serves both. So no other
// origin ever needs to read our responses, and we send no Access-Control-*
// headers at all: the browser's default ("other sites can't read this") applies.
// (Express lesson 07 and the MongoDB mini-project needed CORS because the front
// end was on a different port. One origin is simpler AND safer.)

// ---------- 3. CSRF defence: check the Origin header on changes ----------
// Browsers add an Origin header to every POST, PUT, PATCH and DELETE (same-site
// ones too). Without CORS, another site can't READ our answers, but its request
// itself still reaches the server and runs. So for anything that changes data,
// refuse it here if it came from a site that isn't ours. (Requests with no Origin, like curl or a mobile app, pass:
// they can't carry a victim's cookie, and still need a valid token.)
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function checkOrigin(req, res, next) {
    const origin = req.get("Origin");
    if (SAFE_METHODS.has(req.method) || !origin || appOrigins.includes(origin)) {
        return next();
    }
    next(httpError(403, "Request from an origin that isn't allowed"));
}

// ---------- 4. Rate limits ----------
// Every rate-limit answer uses the same error shape as the rest of the API
function tooManyRequests(message) {
    return (req, res, next, options) => {
        res.status(options.statusCode).json({ error: { status: options.statusCode, message } });
    };
}

// A general limit for the whole API, so one client can't flood it
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 300, // requests per IP address per window
    standardHeaders: "draft-8", // send RateLimit and RateLimit-Policy headers
    legacyHeaders: false, // don't send the old X-RateLimit-* headers
    handler: tooManyRequests("Too many requests. Please slow down."),
});

// A much stricter limit for logins, to stop password guessing
const loginLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    limit: 5, // failed attempts per IP address per minute
    skipSuccessfulRequests: true, // only FAILED logins count
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: tooManyRequests("Too many login attempts. Try again later."),
});

module.exports = { securityHeaders, checkOrigin, apiLimiter, loginLimiter };
