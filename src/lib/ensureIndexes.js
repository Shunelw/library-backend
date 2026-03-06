import { getClientPromise } from "@/lib/mongodb";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const USER_COLLECTION = process.env.MONGODB_USER_COLLECTION || "users";
const BOOK_COLLECTION = process.env.MONGODB_BOOK_COLLECTION || "books";
const BORROW_COLLECTION = process.env.MONGODB_BORROW_COLLECTION || "borrow_requests";

export async function ensureIndexes() {
  const client = await getClientPromise();
  // FIXED: Replaced placeholder DB and collection names with runtime-configurable values.
  const db = client.db(DB_NAME);
  const userCollection = db.collection(USER_COLLECTION);
  const bookCollection = db.collection(BOOK_COLLECTION);
  const borrowCollection = db.collection(BORROW_COLLECTION);

  await userCollection.createIndex({ username: 1 }, { unique: true, sparse: true });
  await userCollection.createIndex({ email: 1 }, { unique: true, sparse: true });
  await userCollection.createIndex({ role: 1 });

  await bookCollection.createIndex({ title: 1 });
  await bookCollection.createIndex({ author: 1 });
  await bookCollection.createIndex({ status: 1 });

  await borrowCollection.createIndex({ userId: 1 });
  await borrowCollection.createIndex({ status: 1 });
  await borrowCollection.createIndex({ createdAt: -1 });

  return {
    dbName: DB_NAME,
    userCollection: USER_COLLECTION,
    bookCollection: BOOK_COLLECTION,
    borrowCollection: BORROW_COLLECTION,
  };
}
