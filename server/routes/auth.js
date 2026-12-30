// /api/auth: who you are
const express = require("express");
const auth = require("../controllers/auth");
const validate = require("../middleware/validate");
const requireJson = require("../middleware/require-json");
const { requireLogin } = require("../middleware/auth");
const { loginLimiter } = require("../middleware/security");
const { methodNotAllowed } = require("../middleware/errors");
const { registerBody, loginBody, changePasswordBody } = require("../schemas/auth");

const router = express.Router();

router.route("/register").post(requireJson, validate({ body: registerBody }), auth.register).all(methodNotAllowed("POST"));

// loginLimiter first: blocked clients never get as far as a password check
router.route("/login").post(loginLimiter, requireJson, validate({ body: loginBody }), auth.login).all(methodNotAllowed("POST"));

router.route("/logout").post(requireLogin, auth.logout).all(methodNotAllowed("POST"));

router.route("/me").get(requireLogin, auth.me).all(methodNotAllowed("GET, HEAD"));

router
    .route("/change-password")
    .post(requireLogin, requireJson, validate({ body: changePasswordBody }), auth.changePassword)
    .all(methodNotAllowed("POST"));

module.exports = router;
