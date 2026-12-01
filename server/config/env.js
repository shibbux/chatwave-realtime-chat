/**
 * Centralised environment resolution.
 *
 * JWT_SECRET: if it is not set we fall back to a clearly-warned,
 * development-only secret instead of letting `jwt.sign` throw
 * "secretOrPrivateKey must have a value" at request time (which turned
 * every register/login into a 500 for anyone who forgot their .env).
 * The fallback is NOT safe for production — set a real JWT_SECRET.
 */
let warned = false;

const getJwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (!warned) {
    warned = true;
    console.warn(
      "⚠️  JWT_SECRET is not set — using a development-only fallback secret. " +
        "Set JWT_SECRET in server/.env before deploying."
    );
  }
  return "chatwave-dev-only-secret-do-not-use-in-production";
};

module.exports = { getJwtSecret };
