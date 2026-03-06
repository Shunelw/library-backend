import { requireRole, ROLES } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { getClientPromise } from "@/lib/mongodb";
import bcrypt from "bcrypt";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const USER_COLLECTION = process.env.MONGODB_USER_COLLECTION || "users";

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: corsHeaders,
  });
}

export async function POST(req) {
  const { error: roleError } = requireRole(req, [ROLES.ADMIN]);
  if (roleError) {
    return roleError;
  }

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

  const username = data.username;
  const email = data.email;
  const password = data.password;
  const firstname = data.firstname;
  const lastname = data.lastname;
  const requestedRole = data.role || ROLES.USER;

  if (!username || !email || !password) {
    return NextResponse.json(
      {
        message: "Missing mandatory data",
      },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  if (![ROLES.ADMIN, ROLES.USER].includes(requestedRole)) {
    return NextResponse.json(
      {
        message: "Invalid role",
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
    const now = new Date();
    const result = await db.collection(USER_COLLECTION).insertOne({
      username: username,
      email: email,
      password: await bcrypt.hash(password, 10),
      firstname: firstname,
      lastname: lastname,
      role: requestedRole,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });
    return NextResponse.json(
      {
        id: result.insertedId,
      },
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch (exception) {
    const errorMsg = exception.toString().toLowerCase();
    let displayErrorMsg = "Invalid input";

    if (exception?.code === 11000 || errorMsg.includes("duplicate")) {
      if (errorMsg.includes("username")) {
        displayErrorMsg = "Duplicate Username!!";
      } else if (errorMsg.includes("email")) {
        displayErrorMsg = "Duplicate Email!!";
      } else {
        displayErrorMsg = "Duplicate key";
      }
    }

    return NextResponse.json(
      {
        message: displayErrorMsg,
      },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }
}
