// Rules for the auth routes, with joi (lesson 05).
const Joi = require("joi");

const username = Joi.string()
    .trim()
    .min(3)
    .max(20)
    .pattern(/^[a-zA-Z0-9_]+$/)
    .messages({ "string.pattern.base": '"username" may only contain letters, numbers and underscores' });

// bcrypt only looks at the first 72 BYTES of a password and silently ignores
// the rest. So "72 a's + X" and "72 a's + Y" would both log in! We refuse
// anything longer. The "utf8" makes joi count bytes, not characters:
// "é" is 1 character but 2 bytes.
const newPassword = Joi.string()
    .min(8)
    .max(72, "utf8")
    .messages({ "string.max": "{#label} must be at most 72 bytes" });

const registerBody = Joi.object({
    username: username.required(),
    password: newPassword.required(),
});

// For login, only check the TYPE and a sane size. Don't repeat the sign-up
// rules: telling an attacker "passwords are at least 8 characters" helps them.
const loginBody = Joi.object({
    username: Joi.string().max(100).required(),
    password: Joi.string().max(200).required(),
});

const changePasswordBody = Joi.object({
    currentPassword: Joi.string().max(200).required(),
    newPassword: newPassword.required().invalid(Joi.ref("currentPassword")).messages({
        "any.invalid": '"newPassword" must be different from "currentPassword"',
    }),
});

module.exports = { registerBody, loginBody, changePasswordBody };
