import { requireAuth, requireRole, ROLES } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const BOOK_COLLECTION = process.env.MONGODB_BOOK_COLLECTION || "books";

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

function invalidIdResponse() {
  return NextResponse.json(
    { message: "Invalid book id" },
    {
      status: 400,
      headers: corsHeaders,
    }
  );
}

async function getBookIdFromParams(params) {
  // FIXED: Route handler params can be async in newer Next.js versions; normalize before ObjectId validation.
  const resolvedParams = await params;
  return String(resolvedParams?.id ?? "").trim();
}

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: corsHeaders,
  });
}

export async function GET(req, { params }) {
  const { user, error } = requireAuth(req);
  if (error) {
    return error;
  }

  const id = await getBookIdFromParams(params);
  if (!ObjectId.isValid(id)) {
    return invalidIdResponse();
  }

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const book = await db.collection(BOOK_COLLECTION).findOne({ _id: new ObjectId(id) });

    if (!book) {
      return NextResponse.json(
        { message: "Book not found" },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    // FIXED: Prevent USER role from reading soft-deleted books.
    if (book.status === "DELETED" && user.role !== ROLES.ADMIN) {
      return NextResponse.json(
        { message: "Book not found" },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    return NextResponse.json(
      { item: serializeBook(book) },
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

export async function PATCH(req, { params }) {
  const { error: roleError } = requireRole(req, [ROLES.ADMIN]);
  if (roleError) {
    return roleError;
  }

  const id = await getBookIdFromParams(params);
  if (!ObjectId.isValid(id)) {
    return invalidIdResponse();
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

  const updates = {};

  if (typeof payload?.title === "string") {
    const title = payload.title.trim();
    if (!title) {
      return NextResponse.json(
        { message: "Invalid title" },
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }
    updates.title = title;
  }

  if (typeof payload?.author === "string") {
    const author = payload.author.trim();
    if (!author) {
      return NextResponse.json(
        { message: "Invalid author" },
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }
    updates.author = author;
  }

  if (typeof payload?.location === "string") {
    const location = payload.location.trim();
    if (!location) {
      return NextResponse.json(
        { message: "Invalid location" },
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }
    updates.location = location;
  }

  if (payload?.quantity !== undefined) {
    const quantity = Number(payload.quantity);
    if (!Number.isInteger(quantity) || quantity < 0) {
      return NextResponse.json(
        { message: "Invalid quantity" },
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }
    updates.quantity = quantity;
  }

  if (payload?.status !== undefined) {
    if (!["ACTIVE", "DELETED"].includes(payload.status)) {
      return NextResponse.json(
        { message: "Invalid status" },
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }
    updates.status = payload.status;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { message: "No valid fields to update" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  updates.updatedAt = new Date();

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const filter = { _id: new ObjectId(id) };

    const updateResult = await db.collection(BOOK_COLLECTION).updateOne(filter, {
      $set: updates,
    });

    if (updateResult.matchedCount === 0) {
      return NextResponse.json(
        { message: "Book not found" },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    const updatedBook = await db.collection(BOOK_COLLECTION).findOne(filter);

    return NextResponse.json(
      { item: serializeBook(updatedBook) },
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

export async function DELETE(req, { params }) {
  const { error: roleError } = requireRole(req, [ROLES.ADMIN]);
  if (roleError) {
    return roleError;
  }

  const id = await getBookIdFromParams(params);
  if (!ObjectId.isValid(id)) {
    return invalidIdResponse();
  }

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);

    // FIXED: Implemented soft delete by updating status to DELETED instead of removing document.
    const deleteResult = await db.collection(BOOK_COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          status: "DELETED",
          updatedAt: new Date(),
        },
      }
    );

    if (deleteResult.matchedCount === 0) {
      return NextResponse.json(
        { message: "Book not found" },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    return NextResponse.json(
      { message: "Book deleted" },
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
