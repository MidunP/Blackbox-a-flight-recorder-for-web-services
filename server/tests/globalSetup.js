import { MongoBinary } from 'mongodb-memory-server';

/**
 * Ensures the MongoDB test binary is downloaded once sequentially before
 * parallel Vitest workers invoke MongoMemoryServer.create().
 */
export async function setup() {
  await MongoBinary.getPath();
}
