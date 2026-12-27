import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Router } from "express";
import { supabase } from "../db";
import { requireAuth } from "../middleware/requireAuth";
import { requireAdmin } from "../middleware/requireAdmin";
import { bucketName, s3 } from "../s3";
import { deleteRejectedPost } from "../services/rejectedPosts";

const router = Router();
const PREVIEW_TTL_SECONDS = 5 * 60;
const PAGE_SIZE = 50;

router.use(requireAuth, requireAdmin);
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/me", (_req, res) => {
  res.json({ isAdmin: true });
});

function isPostId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

router.get("/posts/pending", async (req, res) => {
  const { after } = req.query;
  if (after !== undefined && !isPostId(after)) {
    return res.status(400).json({ error: "Invalid post cursor" });
  }

  let query = supabase
    .from("posts")
    .select("id, user_id, description, latitude, longitude, photo_date, created_at, status, image_url")
    .eq("status", "pending")
    .order("id", { ascending: true })
    .limit(PAGE_SIZE);
  if (after) query = query.gt("id", after);

  const { data, error } = await query;
  if (error) {
    return res.status(500).json({ error: "Failed to retrieve pending posts" });
  }

  // Review links never enter the public feed's long-lived Redis cache.
  try {
    const posts = await Promise.all(
      data.map(async ({ image_url, ...post }) => ({
        ...post,
        imageUrl: await getSignedUrl(
          s3,
          new GetObjectCommand({ Bucket: bucketName, Key: image_url }),
          { expiresIn: PREVIEW_TTL_SECONDS },
        ),
      })),
    );
    return res.json(posts);
  } catch {
    return res.status(503).json({ error: "Image previews temporarily unavailable" });
  }
});

router.param("id", (_req, res, next, id) => {
  if (!isPostId(id)) {
    return res.status(400).json({ error: "Invalid post ID" });
  }
  next();
});

router.patch("/posts/:id/approve", async (req, res) => {
  const { data, error } = await supabase
    .from("posts")
    .update({ status: "approved" })
    .eq("id", req.params.id)
    .eq("status", "pending")
    .select("id, status");

  if (error) return res.status(500).json({ error: "Failed to approve post" });
  if (!data.length) return res.status(404).json({ error: "Pending post not found" });
  return res.json(data[0]);
});

router.delete("/posts/:id/reject", async (req, res) => {
  // Claim the post before touching storage. A retry can resume an interrupted
  // deletion, but cannot claim a post that was already approved.
  const { data, error } = await supabase
    .from("posts")
    .update({ status: "deleting" })
    .eq("id", req.params.id)
    .in("status", ["pending", "deleting"])
    .select("id, image_url");

  if (error) return res.status(500).json({ error: "Failed to reject post" });
  if (!data.length) return res.status(404).json({ error: "Pending post not found" });

  try {
    await deleteRejectedPost(data[0]);
    return res.json({ success: true });
  } catch {
    return res.status(503).json({ error: "Post hidden. Cleanup will be retried." });
  }
});

export default router;
