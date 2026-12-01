const mongoose = require("mongoose");

const DEFAULT_URI = "mongodb://127.0.0.1:27017/chatwave";

/**
 * Connect to MongoDB. Pass an explicit URI (used by tests with
 * mongodb-memory-server) or fall back to process.env.MONGO_URI, and
 * finally to a local default so a forgotten .env still gives the
 * developer a clear, working starting point instead of a crash.
 */
const connectDB = async (uri) => {
  let mongoUri = uri || process.env.MONGO_URI;
  if (!mongoUri) {
    console.warn(
      `⚠️  MONGO_URI is not set — falling back to ${DEFAULT_URI}. ` +
        "Set MONGO_URI in server/.env to use a different database."
    );
    mongoUri = DEFAULT_URI;
  }
  try {
    const conn = await mongoose.connect(mongoUri);
    console.log(`MongoDB connected: ${conn.connection.host}`);
    return conn;
  } catch (err) {
    throw new Error(
      `Could not connect to MongoDB (${mongoUri}). ` +
        "Is MongoDB running and is MONGO_URI correct? " +
        `Original error: ${err.message}`
    );
  }
};

module.exports = connectDB;
