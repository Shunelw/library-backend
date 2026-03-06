import { ensureIndexes } from "@/lib/ensureIndexes";
import { ROLES } from "@/lib/auth";
import { getClientPromise } from "@/lib/mongodb";
import bcrypt from "bcrypt";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const USER_COLLECTION = process.env.MONGODB_USER_COLLECTION || "users";

const INITIAL_USERS = [
  {
    email: "admin@test.com",
    username: "admin",
    password: "admin123",
    role: ROLES.ADMIN,
  },
  {
    email: "user@test.com",
    username: "user",
    password: "user123",
    role: ROLES.USER,
  },
];

export async function GET(request) {

  const { searchParams } = new URL(request.url);
  const challenge = searchParams.get("pass") ?? false;

  if (!challenge) {
    return NextResponse.json({
      message: "Invalid usage"
    }, {
      status: 400
    })
  }

  const pass = process.env.ADMIN_SETUP_PASS;

  if (challenge != pass) {
    return NextResponse.json({
      message: "Admin password incorrect"
    }, {
      status: 400
    })
  }

  try {
    const indexResult = await ensureIndexes();

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const userCollection = db.collection(USER_COLLECTION);

    let createdUsers = 0;

    for (const seedUser of INITIAL_USERS) {
      const existed = await userCollection.findOne({ email: seedUser.email });
      if (existed) {
        continue;
      }

      // FIXED: Seed required ADMIN/USER accounts so exam login credentials are always available.
      await userCollection.insertOne({
        username: seedUser.username,
        email: seedUser.email,
        password: await bcrypt.hash(seedUser.password, 10),
        role: seedUser.role,
        status: "ACTIVE",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      createdUsers += 1;
    }

    return NextResponse.json({
      message: "Indexes ensured and initial users checked",
      indexResult,
      createdUsers,
    });
  } catch (error) {
    return NextResponse.json(
      {
        message: "Failed to initialize admin data",
      },
      {
        status: 500,
      }
    );
  }
}
