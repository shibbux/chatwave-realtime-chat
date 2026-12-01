const mongoose = require("mongoose");

/** True only for strings that are valid MongoDB ObjectIds. */
const isValidId = (value) =>
  typeof value === "string" && mongoose.Types.ObjectId.isValid(value);

/** True for strings with at least one non-whitespace character. */
const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;

/** Escape a user-supplied string so it can be embedded in a $regex safely. */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

module.exports = { isValidId, isNonEmptyString, escapeRegex };
