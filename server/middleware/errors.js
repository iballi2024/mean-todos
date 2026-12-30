// Errors for the whole API. Every error response has the same shape:
//   { "error": { "status": 404, "message": "...", "details": [ ... ] } }
//
// Express lesson 08's error handler, plus lesson 07's database errors:
// the right status, and none of MongoDB's own wording.
const mongoose = require("mongoose");

function httpError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function sendError(res, status, message, details) {
    res.status(status).json({ error: { status, message, ...(details && { details }) } });
}

// FACTORY (Express lesson 04): use with .all() after a route's real methods
function methodNotAllowed(allowed) {
    const allowHeader = `${allowed}, OPTIONS`;
    return (req, res) => {
        res.set("Allow", allowHeader);
        if (req.method === "OPTIONS") return res.sendStatus(204);
        sendError(res, 405, `${req.method} is not allowed on ${req.originalUrl}`);
    };
}

function notFound(req, res) {
    sendError(res, 404, `No route for ${req.method} ${req.path}`);
}

const CONNECTION_ERRORS = new Set([
    "MongooseServerSelectionError",
    "MongoServerSelectionError",
    "MongoNetworkError",
    "MongoNetworkTimeoutError",
]);

// Lesson 07: a database error → { status, message, details }, or null
function fromDatabaseError(error) {
    if (error instanceof mongoose.Error.ValidationError) {
        return {
            status: 400,
            message: "Validation failed",
            details: Object.entries(error.errors).map(([path, e]) => `${path}: ${e.message}`),
        };
    }
    if (error instanceof mongoose.Error.CastError) return { status: 400, message: `Invalid value for ${error.path}` };
    if (error instanceof mongoose.Error.StrictModeError) return { status: 400, message: "Unknown field" };
    if (error.code === 11000) {
        const field = Object.keys(error.keyValue ?? error.keyPattern ?? {})[0] ?? "value";
        return { status: 409, message: `A record with this ${field} already exists` };
    }
    if (error.code === 50 || error.codeName === "MaxTimeMSExpired") {
        return { status: 503, message: "The request took too long. Please try again." };
    }
    if (CONNECTION_ERRORS.has(error.name)) return { status: 503, message: "The service is temporarily unavailable" };
    return null;
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);

    if (error.type === "entity.parse.failed") return sendError(res, 400, "Body must be valid JSON");
    if (error.type === "entity.too.large") return sendError(res, 413, "Body too large");

    const fromDb = fromDatabaseError(error);
    if (fromDb) {
        if (fromDb.status >= 500) console.error(`${req.method} ${req.originalUrl}:`, error.message);
        return sendError(res, fromDb.status, fromDb.message, fromDb.details);
    }

    const status = error.status || 500;
    if (status >= 500) {
        console.error(error); // full details on the server only
        return sendError(res, status, "Internal server error");
    }
    sendError(res, status, error.message);
}

module.exports = { httpError, methodNotAllowed, notFound, errorHandler, fromDatabaseError };
