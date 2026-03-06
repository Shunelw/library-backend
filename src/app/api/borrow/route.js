import { requireAuth, requireRole, ROLES } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

const DB_NAME = process.env.MONGODB_DB_NAME || "library_management";
const BORROW_COLLECTION = process.env.MONGODB_BORROW_COLLECTION || "borrow_requests";
const BOOK_COLLECTION = process.env.MONGODB_BOOK_COLLECTION || "books";

const BORROW_STATUSES = [
  "INIT",
  "CLOSE-NO-AVAILABLE-BOOK",
  "ACCEPTED",
  "CANCEL-ADMIN",
  "CANCEL-USER",
];
const CANCEL_STATUSES = ["CANCEL-ADMIN", "CANCEL-USER"];

function serializeBorrow(request) {
  return {
    id: String(request._id),
    userId: request.userId,
    bookId: request.bookId || null,
    createdAt: request.createdAt,
    targetDate: request.targetDate,
    status: request.status,
    updatedAt: request.updatedAt || null,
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
    const status = searchParams.get("status");

    const filter = {};
    if (status) {
      if (!BORROW_STATUSES.includes(status)) {
        return NextResponse.json(
          { message: "Invalid status filter" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }
      filter.status = status;
    }

    if (user.role !== ROLES.ADMIN) {
      filter.userId = String(user.id);
    }

    const requests = await db
      .collection(BORROW_COLLECTION)
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json(
      { items: requests.map(serializeBorrow) },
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
  const { user, error: roleError } = requireRole(req, [ROLES.USER]);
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

  const targetDateRaw = payload?.targetDate;
  const rawBookId = payload?.bookId;

  if (!targetDateRaw) {
    return NextResponse.json(
      { message: "targetDate is required" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  const targetDate = new Date(targetDateRaw);
  if (Number.isNaN(targetDate.getTime())) {
    return NextResponse.json(
      { message: "Invalid targetDate" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);

    let borrowStatus = "INIT";
    let normalizedBookId = null;

    const normalizedBookIdInput = rawBookId === undefined || rawBookId === null
      ? ""
      : String(rawBookId).trim();
    const hasBookId =
      normalizedBookIdInput !== "" &&
      normalizedBookIdInput !== "undefined" &&
      normalizedBookIdInput !== "null";

    if (hasBookId) {
      // FIXED: Ignore accidental literal "undefined"/"null" bookId values from client state/query params.
      if (!ObjectId.isValid(normalizedBookIdInput)) {
        return NextResponse.json(
          { message: "Invalid bookId" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }

      normalizedBookId = normalizedBookIdInput;

      const requestedBook = await db.collection(BOOK_COLLECTION).findOne({
        _id: new ObjectId(normalizedBookId),
        status: { $ne: "DELETED" },
      });

      if (!requestedBook) {
        return NextResponse.json(
          { message: "Book not found" },
          {
            status: 404,
            headers: corsHeaders,
          }
        );
      }

      if ((requestedBook.quantity || 0) <= 0) {
        borrowStatus = "CLOSE-NO-AVAILABLE-BOOK";
      }
    }

    const now = new Date();
    const insertResult = await db.collection(BORROW_COLLECTION).insertOne({
      userId: String(user.id),
      bookId: normalizedBookId,
      createdAt: now,
      targetDate,
      status: borrowStatus,
      updatedAt: now,
    });

    const createdRequest = await db.collection(BORROW_COLLECTION).findOne({ _id: insertResult.insertedId });

    return NextResponse.json(
      { item: serializeBorrow(createdRequest) },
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

export async function PATCH(req) {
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

  const requestId = payload?.id;
  const status = payload?.status;

  if (!requestId || !ObjectId.isValid(String(requestId))) {
    return NextResponse.json(
      { message: "Invalid borrow request id" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  if (!BORROW_STATUSES.includes(status)) {
    return NextResponse.json(
      { message: "Invalid borrow status" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  try {
    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const filter = { _id: new ObjectId(String(requestId)) };

    const existingRequest = await db.collection(BORROW_COLLECTION).findOne(filter);
    if (!existingRequest) {
      return NextResponse.json(
        { message: "Borrow request not found" },
        {
          status: 404,
          headers: corsHeaders,
        }
      );
    }

    if (status === "CLOSE-NO-AVAILABLE-BOOK" && existingRequest.bookId) {
      if (!ObjectId.isValid(existingRequest.bookId)) {
        return NextResponse.json(
          { message: "Borrow request has invalid book reference" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }

      const requestedBook = await db.collection(BOOK_COLLECTION).findOne({
        _id: new ObjectId(existingRequest.bookId),
        status: { $ne: "DELETED" },
      });

      // FIXED: Enforced status transition rule for CLOSE-NO-AVAILABLE-BOOK using current book quantity.
      if (!requestedBook || (requestedBook.quantity || 0) > 0) {
        return NextResponse.json(
          { message: "Book is still available, cannot close as no available book" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }
    }

    const previousStatus = existingRequest.status;
    const isTransitionToAccepted = previousStatus !== "ACCEPTED" && status === "ACCEPTED";
    const isTransitionFromAcceptedToCancel =
      previousStatus === "ACCEPTED" && CANCEL_STATUSES.includes(status);

    if (isTransitionToAccepted) {
      if (!existingRequest.bookId) {
        return NextResponse.json(
          { message: "Cannot accept request without bookId" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }

      if (!ObjectId.isValid(existingRequest.bookId)) {
        return NextResponse.json(
          { message: "Borrow request has invalid book reference" },
          {
            status: 400,
            headers: corsHeaders,
          }
        );
      }

      const reserveBookResult = await db.collection(BOOK_COLLECTION).updateOne(
        {
          _id: new ObjectId(existingRequest.bookId),
          status: { $ne: "DELETED" },
          quantity: { $gt: 0 },
        },
        {
          $inc: { quantity: -1 },
          $set: { updatedAt: new Date() },
        }
      );

      if (reserveBookResult.modifiedCount === 0) {
        // FIXED: Auto-close request when admin attempts ACCEPTED but no book stock is available.
        await db.collection(BORROW_COLLECTION).updateOne(filter, {
          $set: {
            status: "CLOSE-NO-AVAILABLE-BOOK",
            updatedAt: new Date(),
          },
        });

        const closedRequest = await db.collection(BORROW_COLLECTION).findOne(filter);
        return NextResponse.json(
          {
            item: serializeBorrow(closedRequest),
            message: "No available book. Request was closed.",
          },
          {
            status: 200,
            headers: corsHeaders,
          }
        );
      }
    }

    if (isTransitionFromAcceptedToCancel && existingRequest.bookId && ObjectId.isValid(existingRequest.bookId)) {
      // FIXED: Restock 1 quantity when an accepted request is canceled.
      await db.collection(BOOK_COLLECTION).updateOne(
        { _id: new ObjectId(existingRequest.bookId) },
        {
          $inc: { quantity: 1 },
          $set: { updatedAt: new Date() },
        }
      );
    }

    await db.collection(BORROW_COLLECTION).updateOne(filter, {
      $set: {
        status,
        updatedAt: new Date(),
      },
    });

    const updatedRequest = await db.collection(BORROW_COLLECTION).findOne(filter);

    return NextResponse.json(
      { item: serializeBorrow(updatedRequest) },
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
