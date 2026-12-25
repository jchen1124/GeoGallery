// Add, Remove, and Get Bookmarks

import { Router } from "express";
import { supabase } from "../db";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();
router.use(requireAuth);

router.post("/", async (req, res) => {
  const { post_id } = req.body ?? {};

  if (!post_id) {
    return res.status(400).json({ error: "Missing post_id" });
  }

  const { data: post, error: postError } = await supabase
    .from("posts")
    .select("id")
    .eq("id", post_id)
    .eq("status", "approved")
    .maybeSingle();

  if (postError) {
    return res.status(500).json({ error: "Failed to verify post" });
  }
  if (!post) {
    return res.status(404).json({ error: "Post not found" });
  }

  const { data, error } = await supabase
    .from("bookmarks")
    .insert({
      user_id: res.locals.userId,
      post_id: post.id,
    })
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "Post already bookmarked" });
    }

    return res.status(500).json({ error: error.message });
  }

  res.status(201).json(data);
});

router.delete("/:postId", async (req, res) => {
  const { postId } = req.params;

  const { error } = await supabase
    .from("bookmarks")
    .delete()
    .eq("user_id", res.locals.userId)
    .eq("post_id", Number(postId));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  res.json({ success: true });
});

router.get("/", async (_req, res) => {
  const { data, error } = await supabase
    .from("bookmarks")
    .select("posts!inner(*)")
    .eq("user_id", res.locals.userId)
    .eq("posts.status", "approved")
    .order("created_at", { ascending: false });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const posts = (data ?? []).map((bookmark) => bookmark.posts);

  res.json(posts);
});

export default router;
