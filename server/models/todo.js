// The Todo model. Replaces Express lesson 08's data/todos-store.js.
//
// THE RULE from that lesson still holds, and now it lives in every QUERY:
// a todo is always looked up together with its owner, { _id, owner }.
// Someone else's todo is simply not found (lesson 05: IDOR).
const mongoose = require("mongoose");

const todoSchema = new mongoose.Schema(
    {
        owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
        title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
        completed: { type: Boolean, default: false },
    },
    { timestamps: true, strict: "throw" },
);

// Every todo query starts with the owner, and the list is sorted newest first.
// Owner first in the index (lesson 04's E-S-R): equality, then sort.
todoSchema.index({ owner: 1, createdAt: -1 });

// What a client may see of a todo (the owner is implied: it's always you)
function presentTodo(todo) {
    return {
        id: String(todo._id),
        title: todo.title,
        completed: todo.completed,
        createdAt: todo.createdAt,
        updatedAt: todo.updatedAt,
    };
}

const Todo = mongoose.model("Todo", todoSchema);

module.exports = { Todo, presentTodo };
