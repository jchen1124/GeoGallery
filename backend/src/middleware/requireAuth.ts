import type { RequestHandler } from "express";
import { supabase } from "../db";

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = req.get("Authorization")?.match(/^Bearer +([^\s]+)$/i)?.[1]; // Extracts the token from the request
  if (!token) {
    res.status(401).json({ error: "Sign in required" });
    return;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token); // Asks supabase to verify that token
    if (error && (!error.status || error.status >= 500 || error.status === 429)) {
      res.status(503).json({ error: "Authentication temporarily unavailable" });
      return;
    }
    if (error || !data.user?.id) {
      res.status(401).json({ error: "Invalid or expired session" });
      return;
    }
    res.locals.userId = data.user.id; // if successful, store the user id in res.locals(temporary storage that middleware functions can share during a single HTTP request) for downstream middleware and route handlers
  } catch {
    res.status(503).json({ error: "Authentication temporarily unavailable" });
    return;
  }

  next();
};
