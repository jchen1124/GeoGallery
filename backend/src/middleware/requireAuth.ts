import type { RequestHandler } from "express";
import { supabase } from "../db";

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = req.get("Authorization")?.match(/^Bearer +([^\s]+)$/i)?.[1];
  if (!token) {
    res.status(401).json({ error: "Sign in required" });
    return;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error && (!error.status || error.status >= 500 || error.status === 429)) {
      res.status(503).json({ error: "Authentication temporarily unavailable" });
      return;
    }
    if (error || !data.user?.id) {
      res.status(401).json({ error: "Invalid or expired session" });
      return;
    }
    res.locals.userId = data.user.id;
  } catch {
    res.status(503).json({ error: "Authentication temporarily unavailable" });
    return;
  }

  next();
};
