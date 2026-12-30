// Register, log in, log out, and the logged-in user's own account.
// Express lesson 08's controller, with the in-memory store swapped for the User model.
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const config = require("../config");
const { User, presentUser } = require("../models/user");
const { httpError } = require("../middleware/errors");

const cookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: config.isProduction,
    path: "/",
};

// Unknown users are checked against this, so they take as long as a wrong password
const dummyHash = bcrypt.hashSync(`no-such-user-${Math.random()}`, config.bcryptCost);

function signToken(user) {
    // sub: the user's id, as a string. v: their tokenVersion. Bumping it later cancels this token.
    return jwt.sign({ sub: String(user._id), v: user.tokenVersion }, config.jwtSecret, {
        algorithm: "HS256",
        expiresIn: config.tokenLifetime,
    });
}

function setLoginCookie(res, token) {
    res.cookie("token", token, { ...cookieOptions, maxAge: config.cookieMaxAgeMs });
}

// POST /api/auth/register
async function register(req, res) {
    const { username, password } = req.valid.body;
    const passwordHash = await bcrypt.hash(password, config.bcryptCost);
    try {
        // No "is it taken?" check first: two sign-ups at once would both pass it.
        // The unique index on username decides, in the database, in one step.
        const user = await User.create({ username, passwordHash }); // role is always "user" (see scripts/make-admin.js)
        res.status(201).json({ user: presentUser(user) });
    } catch (error) {
        if (error.code === 11000) throw httpError(409, "That username is taken");
        throw error;
    }
}

// POST /api/auth/login
async function login(req, res) {
    const { username, password } = req.valid.body; // joi: both are strings (lesson 06, layer 1)
    const user = await User.findOne({ username: username.toLowerCase() }).select("+passwordHash");

    const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);
    if (!user || !passwordOk) throw httpError(401, "Invalid username or password");

    const token = signToken(user);
    setLoginCookie(res, token);
    res.json({ user: presentUser(user), token }); // presentUser: the hash we loaded never leaves
}

// POST /api/auth/logout (needs a login, so we know whose tokens to cancel)
async function logout(req, res) {
    // $inc: atomic, so it can't be lost to another request changing the user (lesson 02)
    await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
    res.clearCookie("token", cookieOptions);
    res.json({ message: "Logged out" });
}

// GET /api/auth/me
async function me(req, res) {
    res.json({ user: presentUser(req.user) });
}

// POST /api/auth/change-password
async function changePassword(req, res) {
    const { currentPassword, newPassword } = req.valid.body;
    // requireLogin loaded the user WITHOUT the hash. This is the one other place that needs it.
    const user = await User.findById(req.user._id).select("+passwordHash");
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
        throw httpError(401, "Current password is wrong");
    }

    // New hash AND a new token version, in one update. Anyone holding an old
    // token (a thief, say) is logged out. This client gets a fresh token.
    const updated = await User.findByIdAndUpdate(
        user._id,
        { $set: { passwordHash: await bcrypt.hash(newPassword, config.bcryptCost) }, $inc: { tokenVersion: 1 } },
        { returnDocument: "after" },
    );
    const token = signToken(updated);
    setLoginCookie(res, token);
    res.json({ message: "Password changed. Other sessions have been logged out.", token });
}

module.exports = { register, login, logout, me, changePassword };
