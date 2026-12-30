// A reusable validation middleware FACTORY (the pattern from lesson 03).
//
//   router.post("/register", validate({ body: registerSchema }), handler)
//   router.get("/users", validate({ query: listUsersQuery }), handler)
//
// It checks each part of the request against its joi schema. If anything is
// wrong, the request stops here with a 400 listing EVERY problem. If it's all
// fine, the cleaned values are put on req.valid for the handler to use.

const PARTS = ["params", "query", "body"];

function validate(schemas) {
    return (req, res, next) => {
        const valid = {};
        const details = [];

        for (const part of PARTS) {
            const schema = schemas[part];
            if (!schema) continue;

            const { error, value } = schema.validate(req[part] ?? {}, {
                abortEarly: false, // report every problem, not just the first
            });

            if (error) {
                for (const item of error.details) details.push(item.message);
            } else {
                valid[part] = value;
            }
        }

        if (details.length > 0) {
            return res.status(400).json({
                error: { status: 400, message: "Validation failed", details },
            });
        }

        // Why req.valid and not req.body / req.query?
        // In Express 5, req.query is read-only: assigning to it silently does nothing.
        // Keeping the clean values in one place also makes it obvious in a handler
        // whether it's using checked data (req.valid) or raw data (req.body).
        // Merge, so a route can use validate() more than once
        req.valid = { ...req.valid, ...valid };
        next();
    };
}

module.exports = validate;
