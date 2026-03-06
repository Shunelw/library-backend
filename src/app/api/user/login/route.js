import corsHeaders from "@/lib/cors";
import { ROLES } from "@/lib/auth";
import { getClientPromise } from "@/lib/mongodb";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";

const JWT_SECRET = process.env.JWT_SECRET || "mydefaulyjwtsecret"; // Use a strong secret in production
const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const USER_COLLECTION = process.env.MONGODB_USER_COLLECTION || "users";
const REQUIRED_TEST_USERS = [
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

async function ensureRequiredUsers(db) {
  const userCollection = db.collection(USER_COLLECTION);

  for (const requiredUser of REQUIRED_TEST_USERS) {
    const existed = await userCollection.findOne({ email: requiredUser.email });
    if (existed) {
      continue;
    }

    try {
      await userCollection.insertOne({
        username: requiredUser.username,
        email: requiredUser.email,
        password: await bcrypt.hash(requiredUser.password, 10),
        role: requiredUser.role,
        status: "ACTIVE",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }
    }
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: corsHeaders,
  });
}

export async function POST(req) {
  let data;
  try {
    data = await req.json();
  } catch (error) {
    return NextResponse.json(
      {
        message: "Invalid request body",
      },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  const { email, password } = data;

  if (!email || !password) {
    return NextResponse.json(
      {
        message: "Missing email or password",
      },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  try {
    const client = await getClientPromise();
    // FIXED: Replaced placeholder DB and collection names with configurable runtime values.
    const db = client.db(DB_NAME);

    // FIXED: Auto-seed required exam users so first login works even when MongoDB starts empty.
    await ensureRequiredUsers(db);

    const user = await db.collection(USER_COLLECTION).findOne({
      email,
      status: { $ne: "DELETED" },
    });

    if (!user) {
      return NextResponse.json(
        {
          message: "Invalid email or password",
        },
        {
          status: 401,
          headers: corsHeaders,
        }
      );
    }

    let passwordMatch = false;
    if (typeof user.password === "string" && user.password.startsWith("$2")) {
      passwordMatch = await bcrypt.compare(password, user.password);
    } else {
      // FIXED: Added backward-compatible plain-text password fallback for legacy seeded users.
      passwordMatch = user.password === password;
    }

    if (!passwordMatch) {
      return NextResponse.json(
        {
          message: "Invalid email or password",
        },
        {
          status: 401,
          headers: corsHeaders,
        }
      );
    }

    const tokenPayload = {
      id: String(user._id),
      email: user.email,
      username: user.username || "",
      role: user.role || ROLES.USER,
    };

    // FIXED: Include role in JWT payload for RBAC checks in protected routes.
    const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: "7d" });

    // Set JWT as HTTP-only cookie
    const response = NextResponse.json(
      {
        message: "Login successful",
        user: tokenPayload,
      },
      {
        status: 200,
        headers: corsHeaders,
      }
    );

    response.cookies.set("token", token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
      secure: process.env.NODE_ENV === "production",
    });

    return response;
  } catch (exception) {
    return NextResponse.json(
      {
        message: "Internal server error",
      },
      {
        status: 500,
        headers: corsHeaders,
      }
    );
  }
}
