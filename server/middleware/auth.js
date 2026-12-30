// Authentication and authorisation as middleware (Express lesson 06).
//
//   requireLogin            → 401 if we don't know who you are
//   requireRole("admin")    → 403 if we know who you are, but you're not allowed
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { jwtSecret } = require("../config");
const { User } = require("../models/user");
const { httpError } = require("./errors");

function getToken(req) {
    const header = req.get("Authorization") || "";
    if (header.startsWith("Bearer ")) return header.slice(7);
    return req.cookies.token;
}

async function requireLogin(req, res, next) {
    const token = getToken(req);
    if (typeof token !== "string" || !token) throw httpError(401, "Not logged in");

    let payload;
    try {
        payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
    } catch {
        throw httpError(401, "Invalid or expired token");
    }

    // The token is signed by us, but check its contents anyway before they reach a query
    if (!mongoose.isValidObjectId(payload.sub) || !Number.isInteger(payload.v)) {
        throw httpError(401, "Invalid or expired token");
    }

    // One query per request: the user exists, AND the token's version is still current.
    // Logout and password changes bump tokenVersion, so all older tokens fail here.
    // (No passwordHash: select: false keeps it out of req.user.)
    const user = await User.findOne({ _id: payload.sub, tokenVersion: payload.v }).lean();
    if (!user) throw httpError(401, "Invalid or expired token");

    req.user = user;
    next();
}

function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) throw httpError(403, `${role} only`);
        next();
    };
}

module.exports = { requireLogin, requireRole };
