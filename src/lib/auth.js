import corsHeaders from "@/lib/cors";
import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";

const JWT_SECRET = process.env.JWT_SECRET || "mydefaulyjwtsecret";

export const ROLES = Object.freeze({
  ADMIN: "ADMIN",
  USER: "USER",
});

function getTokenFromRequest(req) {
  const cookieToken = req.cookies.get("token")?.value;
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  return null;
}

export function unauthorized(message = "Unauthorized") {
  return NextResponse.json(
    { message },
    {
      status: 401,
      headers: corsHeaders,
    }
  );
}

export function forbidden(message = "Forbidden") {
  return NextResponse.json(
    { message },
    {
      status: 403,
      headers: corsHeaders,
    }
  );
}

export function requireAuth(req) {
  const token = getTokenFromRequest(req);
  if (!token) {
    return { error: unauthorized("Authentication required") };
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    return { user: payload };
  } catch (error) {
    return { error: unauthorized("Invalid or expired token") };
  }
}

export function requireRole(req, allowedRoles = []) {
  const authResult = requireAuth(req);
  if (authResult.error) {
    return authResult;
  }

  const normalizedRoles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  const userRole = authResult.user?.role || ROLES.USER;

  if (normalizedRoles.length > 0 && !normalizedRoles.includes(userRole)) {
    return { error: forbidden("Insufficient role"), user: authResult.user };
  }

  return { user: authResult.user };
}
