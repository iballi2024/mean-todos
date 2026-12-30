// Rules for the todo routes, with joi (lesson 05).
const Joi = require("joi");

const title = Joi.string().trim().min(1).max(200);
const completed = Joi.boolean().strict(); // JSON true / false only, not "true"

// POST /api/todos
const createBody = Joi.object({
    title: title.required(),
});

// PUT /api/todos/:id: replace, so every field is required
const replaceBody = Joi.object({
    title: title.required(),
    completed: completed.required(),
});

// PATCH /api/todos/:id: change some fields, but at least one
const updateBody = Joi.object({
    title,
    completed,
})
    .min(1)
    .messages({ "object.min": "Send title, completed, or both" });

// GET /api/todos?completed=true&page=2&limit=10
// Query values are strings, so joi converts them here (no .strict())
const listQuery = Joi.object({
    completed: Joi.boolean(),
    page: Joi.number().integer().min(1).max(10_000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
});

// (Ids are checked by checkId in middleware/check-id.js: a bad id is a 404.)

module.exports = { createBody, replaceBody, updateBody, listQuery };
