// For router.param("id", ...): a value that can't be an ObjectId is a 404,
// before any query runs (MongoDB lessons 05 and 07). Not a 400, and not a
// CastError: a bad id and a missing record should look exactly the same.
const mongoose = require("mongoose");
const { httpError } = require("./errors");

function checkId(notFoundMessage) {
    return (req, res, next, id) => {
        if (!mongoose.isValidObjectId(id)) return next(httpError(404, notFoundMessage));
        next();
    };
}

module.exports = checkId;
