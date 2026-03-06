import { requireAuth } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const USER_COLLECTION = process.env.MONGODB_USER_COLLECTION || "users";

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: corsHeaders,
  });
}

export async function GET(req) {
  const { user, error } = requireAuth(req);
  if (error) {
    return error;
  }

  try {
    const client = await getClientPromise();
    // FIXED: Replaced invalid placeholder DB access and undefined `user` usage with authenticated JWT payload.
    const db = client.db(DB_NAME);

    let profile = null;
    if (ObjectId.isValid(user.id)) {
      profile = await db.collection(USER_COLLECTION).findOne({ _id: new ObjectId(user.id) });
    }

    if (!profile) {
      profile = await db.collection(USER_COLLECTION).findOne({ email: user.email });
    }

    if (!profile) {
      return NextResponse.json(
        {
          message: "User profile not found",
        },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    const responseProfile = {
      id: String(profile._id),
      username: profile.username || "",
      email: profile.email,
      firstname: profile.firstname || "",
      lastname: profile.lastname || "",
      role: profile.role || "USER",
      status: profile.status || "ACTIVE",
    };

    return NextResponse.json(responseProfile, {
      status: 200,
      headers: corsHeaders,
    });
  } catch (error) {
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
