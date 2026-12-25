import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { requireAdmin } from "../middleware/requireAdmin";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/me", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ isAdmin: true });
});

export default router;
