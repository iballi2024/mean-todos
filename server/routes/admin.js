// /api/admin: admins only
const express = require("express");
const admin = require("../controllers/admin");
const { requireLogin, requireRole } = require("../middleware/auth");
const { methodNotAllowed } = require("../middleware/errors");
const checkId = require("../middleware/check-id");

const router = express.Router();

// Every route below needs a login AND the admin role, including any added later
router.use(requireLogin, requireRole("admin"));

router.route("/users").get(admin.listUsers).all(methodNotAllowed("GET, HEAD"));
router.param("id", checkId("User not found"));
router.route("/users/:id").delete(admin.deleteUser).all(methodNotAllowed("DELETE"));

module.exports = router;
