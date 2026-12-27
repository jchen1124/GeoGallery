import type { RequestHandler } from "express";

// Only trust the identity verified by requireAuth.
export const requireAdmin: RequestHandler = (_req, res, next) => {
  const adminId = process.env.ADMIN_USER_ID?.trim();
  if (!adminId || res.locals.userId !== adminId) {
    res.status(403).json({ error: "Administrator access required" });
    return;
  }

  next();
};
