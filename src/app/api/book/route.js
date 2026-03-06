import { requireAuth, requireRole, ROLES } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { getClientPromise } from "@/lib/mongodb";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const BOOK_COLLECTION = process.env.MONGODB_BOOK_COLLECTION || "books";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function serializeBook(book) {
  return {
    id: String(book._id),
    title: book.title,
    author: book.author,
    quantity: book.quantity,
    location: book.location,
    status: book.status,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
  };
}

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
    const db = client.db(DB_NAME);
    const { searchParams } = new URL(req.url);

    const title = searchParams.get("title")?.trim();
    const author = searchParams.get("author")?.trim();
    const includeDeleted = searchParams.get("includeDeleted");

    const filter = {};
    if (title) {
      filter.title = { $regex: escapeRegExp(title), $options: "i" };
    }
    if (author) {
      filter.author = { $regex: escapeRegExp(author), $options: "i" };
    }

    // FIXED: Enforced soft-delete visibility rule so USER cannot see DELETED books.
    if (user.role !== ROLES.ADMIN || includeDeleted === "false") {
      filter.status = { $ne: "DELETED" };
    }

    const books = await db.collection(BOOK_COLLECTION).find(filter).sort({ createdAt: -1 }).toArray();

    return NextResponse.json(
      { items: books.map(serializeBook) },
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch (error) {
    return NextResponse.json(
      { message: "Internal server error" },
      {
        status: 500,
        headers: corsHeaders,
      }
    );
  }
}

export async function POST(req) {
  const { error: roleError } = requireRole(req, [ROLES.ADMIN]);
  if (roleError) {
    return roleError;
  }

  let payload;
  try {
    payload = await req.json();
  } catch (error) {
    return NextResponse.json(
      { message: "Invalid request body" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  const title = payload?.title?.trim?.() || "";
  const author = payload?.author?.trim?.() || "";
  const location = payload?.location?.trim?.() || "";
  const quantity = Number(payload?.quantity);

  if (!title || !author || !location || !Number.isInteger(quantity) || quantity < 0) {
    return NextResponse.json(
      { message: "Invalid book data" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const now = new Date();

    const insertResult = await db.collection(BOOK_COLLECTION).insertOne({
      title,
      author,
      quantity,
      location,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });

    const created = await db.collection(BOOK_COLLECTION).findOne({ _id: insertResult.insertedId });

    return NextResponse.json(
      { item: serializeBook(created) },
      {
        status: 201,
        headers: corsHeaders,
      }
    );
  } catch (error) {
    return NextResponse.json(
      { message: "Internal server error" },
      {
        status: 500,
        headers: corsHeaders,
      }
    );
  }
}
