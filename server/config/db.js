const mongoose = require("mongoose");

/**
 * Connect to MongoDB. Pass an explicit URI (used by tests with
 * mongodb-memory-server) or fall back to process.env.MONGO_URI.
 */
const connectDB = async (uri) => {
  const mongoUri = uri || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI is not set");
  }
  const conn = await mongoose.connect(mongoUri);
  console.log(`MongoDB connected: ${conn.connection.host}`);
  return conn;
};

module.exports = connectDB;
