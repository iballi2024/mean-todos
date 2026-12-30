// Route-level middleware for POST, PUT and PATCH: the body must be a JSON object.
const { httpError } = require("./errors");

function requireJson(req, res, next) {
    // express.json() only parses requests that SAY they're JSON.
    // Anything else would leave req.body undefined (Express 5), so refuse it clearly.
    // req.is() is also false when there's no body at all.
    if (!req.is("application/json")) {
        return next(httpError(415, "Send a JSON body with Content-Type: application/json"));
    }

    // Valid JSON isn't always an object: [1, 2] and "hello" are valid JSON too
    const body = req.body;
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        return next(httpError(400, "Body must be a JSON object"));
    }

    next();
}

module.exports = requireJson;
