import mongoose from 'mongoose';

// Runs `work` in a MongoDB transaction: every write in it is saved together, or none is.
// Retries on transient write conflicts (two people saving the same item at once).
export function inTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work);
}
