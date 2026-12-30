// The User model. Replaces Express lesson 08's data/users-store.js.
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        // Stored lowercased, so "Bob" and "bob" are the same account (lesson 04).
        // The unique index makes the DATABASE refuse a duplicate, even when two
        // sign-ups arrive at the same moment. No "check first" race.
        username: { type: String, required: true, trim: true, lowercase: true, minlength: 3, maxlength: 20, match: /^[a-z0-9_]+$/ },
        passwordHash: { type: String, required: true, select: false }, // lesson 03: never loaded unless asked for
        role: { type: String, enum: ["user", "admin"], default: "user" },
        // Bumped (with $inc) on logout and password change: every older token stops working
        tokenVersion: { type: Number, default: 0, min: 0 },
        // How many todos this user has, kept up to date with $inc. Lets the 100-todo
        // limit be checked and changed in ONE atomic step (lesson 02).
        todoCount: { type: Number, default: 0, min: 0 },
    },
    { timestamps: true, strict: "throw" },
);

userSchema.index({ username: 1 }, { unique: true });

// What the outside world may see: never the hash, the token version or __v (lesson 05)
function presentUser(user) {
    return { id: String(user._id), username: user.username, role: user.role, createdAt: user.createdAt };
}

const User = mongoose.model("User", userSchema);

module.exports = { User, presentUser };
