// /api/todos: the logged-in user's own todos
const express = require("express");
const todos = require("../controllers/todos");
const validate = require("../middleware/validate");
const requireJson = require("../middleware/require-json");
const { requireLogin } = require("../middleware/auth");
const { methodNotAllowed } = require("../middleware/errors");
const checkId = require("../middleware/check-id");
const { createBody, replaceBody, updateBody, listQuery } = require("../schemas/todos");

const router = express.Router();

// Every todo route needs a login. req.user is the owner from here on.
router.use(requireLogin);

router
    .route("/")
    .get(validate({ query: listQuery }), todos.list)
    .post(requireJson, validate({ body: createBody }), todos.create)
    .all(methodNotAllowed("GET, HEAD, POST"));

// Any route with :id: a bad id is "not found", before any query (MongoDB lesson 07)
router.param("id", checkId("Todo not found"));

router
    .route("/:id")
    .get(todos.getOne)
    .put(requireJson, validate({ body: replaceBody }), todos.update)
    .patch(requireJson, validate({ body: updateBody }), todos.update)
    .delete(todos.remove)
    .all(methodNotAllowed("GET, HEAD, PUT, PATCH, DELETE"));

module.exports = router;
