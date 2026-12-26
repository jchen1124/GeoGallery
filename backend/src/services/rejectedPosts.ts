import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { supabase } from "../db";
import { redisClient } from "../redis";
import { bucketName, s3 } from "../s3";

type RejectedPost = { id: number; image_url: string };

// Keep the row as the durable retry record until both external deletes succeed.
export async function deleteRejectedPost(post: RejectedPost) {
  await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: post.image_url }));
  await redisClient.del(`s3:signed-url:v1:${post.image_url}`);

  const { error } = await supabase
    .from("posts")
    .delete()
    .eq("id", post.id)
    .eq("status", "deleting")
    .eq("image_url", post.image_url);
  if (error) throw new Error("Failed to remove rejected post");
}

export async function retryRejectedPosts() {
  let after = 0;
  const batchSize = 10;
  // Advance past failures so one broken object cannot block the rest of the queue.
  while (true) {
    const { data, error } = await supabase
      .from("posts")
      .select("id, image_url")
      .eq("status", "deleting")
      .gt("id", after)
      .order("id")
      .limit(batchSize);
    if (error) throw new Error("Failed to load rejected posts");

    const results = await Promise.allSettled(data.map(deleteRejectedPost));
    const failures = results.filter((result) => result.status === "rejected").length;
    if (failures) console.error("Rejected post cleanup failures:", failures);
    if (data.length < batchSize) return;
    after = data[data.length - 1].id;
  }
}

export function startRejectionCleanup() {
  const run = async () => {
    try {
      await retryRejectedPosts();
    } catch {
      console.error("Could not check for unfinished post deletions");
    } finally {
      setTimeout(run, 60_000).unref();
    }
  };
  void run();
}
