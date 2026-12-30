// The logged-in user's own todos.
//
// THE RULE: every query includes owner: req.user._id. A user can only ever
// reach their own todos. Someone else's todo doesn't exist for them: it's a
// 404, exactly the same as an id that was never used (MongoDB lesson 05).
const mongoose = require("mongoose");
const config = require("../config");
const { Todo, presentTodo } = require("../models/todo");
const { User } = require("../models/user");
const { httpError } = require("../middleware/errors");

const notFound = () => httpError(404, "Todo not found");

// GET /api/todos?completed=false&page=1&limit=20
async function list(req, res) {
    const { completed, page, limit } = req.valid.query;
    const filter = { owner: req.user._id };
    if (completed !== undefined) filter.completed = completed;

    // skip() is fine HERE: a user has at most 100 todos, so the deepest page is
    // cheap. For an unbounded list, use range pagination (MongoDB lesson 04).
    const [count, todos] = await Promise.all([
        Todo.countDocuments(filter),
        Todo.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .maxTimeMS(config.queryTimeoutMs)
            .lean(),
    ]);
    res.json({ count, page, limit, pages: Math.ceil(count / limit), data: todos.map(presentTodo) });
}

// GET /api/todos/:id
async function getOne(req, res) {
    const todo = await Todo.findOne({ _id: req.params.id, owner: req.user._id }).lean();
    if (!todo) throw notFound();
    res.json(presentTodo(todo));
}

// POST /api/todos
async function create(req, res) {
    // The 100-todo limit, checked and counted in ONE atomic step (MongoDB lesson 02).
    // "Count, then create" would let 50 requests at once all see 99 and all succeed.
    const reserved = await User.updateOne(
        { _id: req.user._id, todoCount: mongoose.trusted({ $lt: config.maxTodosPerUser }) }, // our operator (lesson 07)
        { $inc: { todoCount: 1 } },
    );
    if (reserved.modifiedCount === 0) {
        throw httpError(403, `You can have at most ${config.maxTodosPerUser} todos`);
    }

    try {
        // The owner comes from the LOGIN, never from the body (joi refuses "owner" anyway)
        const todo = await Todo.create({ owner: req.user._id, title: req.valid.body.title });
        res.status(201).location(`${req.baseUrl}/${todo._id}`).json(presentTodo(todo));
    } catch (error) {
        // The todo wasn't created, so give the reserved place back
        await User.updateOne({ _id: req.user._id }, { $inc: { todoCount: -1 } });
        throw error;
    }
}

// PUT /api/todos/:id and PATCH /api/todos/:id
// (joi has already decided which fields are required for each, and allows only
// title and completed: the update is built from those, never from req.body)
async function update(req, res) {
    const todo = await Todo.findOneAndUpdate(
        { _id: req.params.id, owner: req.user._id },
        { $set: req.valid.body },
        { returnDocument: "after" },
    ).lean();
    if (!todo) throw notFound();
    res.json(presentTodo(todo));
}

// DELETE /api/todos/:id
async function remove(req, res) {
    const result = await Todo.deleteOne({ _id: req.params.id, owner: req.user._id });
    if (result.deletedCount === 0) throw notFound();
    await User.updateOne({ _id: req.user._id }, { $inc: { todoCount: -1 } });
    res.sendStatus(204);
}

module.exports = { list, getOne, create, update, remove };
