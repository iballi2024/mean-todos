// Admin-only actions. The routes file guards every one with requireRole("admin").
const { User, presentUser } = require("../models/user");
const { Todo } = require("../models/todo");
const { httpError } = require("../middleware/errors");

// GET /api/admin/users: every user, with how many todos they have
async function listUsers(req, res) {
    // todoCount is kept on each user (see controllers/todos.js), so this is ONE
    // query. The Express version loaded every todo of every user to count them.
    const everyone = await User.find().sort({ createdAt: 1 }).limit(1000).lean();
    res.json({
        count: everyone.length,
        data: everyone.map((user) => ({ ...presentUser(user), todoCount: user.todoCount })),
    });
}

// DELETE /api/admin/users/:id: delete a user and their todos
async function deleteUser(req, res) {
    const { id } = req.params;
    if (id === String(req.user._id)) {
        // Stops the only admin locking everyone out by accident
        throw httpError(400, "You can't delete your own account here");
    }
    if (!(await User.exists({ _id: id }))) throw httpError(404, "User not found");

    // Children first, the user last (MongoDB lesson 05): if this stops half-way,
    // the user still exists, and deleting them again finishes the job.
    await Todo.deleteMany({ owner: id });
    await User.deleteOne({ _id: id }); // their tokens now fail requireLogin's lookup at once
    res.sendStatus(204);
}

module.exports = { listUsers, deleteUser };
