import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "../lib/api";
import { useAlert } from "../components/Alert";

export type Submission = {
  id: number;
  imageUrl: string;
  user_id: string | null;
  description: string | null;
  created_at: string;
  photo_date: string | null;
  latitude: number;
  longitude: number;
};

type Decision = "approve" | "reject";
const PAGE_SIZE = 50;

export function useReviewQueue() {
  const { showAlert } = useAlert();
  const [posts, setPosts] = useState<Submission[]>([]);
  const [selectedId, select] = useState<number>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [more, setMore] = useState(false);
  const [decision, setDecision] = useState<Decision>();
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async (after?: number) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await authenticatedFetch(
        `/api/admin/posts/pending${after ? "?after=" + after : ""}`,
        { signal: controller.signal },
      );
      if (response.status === 401 || response.status === 403) return setDenied(true);
      if (!response.ok) throw new Error();
      const batch: Submission[] = await response.json();
      if (!Array.isArray(batch)) throw new Error();
      if (controller.signal.aborted) return;
      setPosts(previous => after ? [...previous, ...batch] : batch);
      setMore(batch.length === PAGE_SIZE);
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t load submissions. Try refreshing the queue.");
    } finally {
      if (active.current === controller) {
        setLoading(false);
        active.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [load]);

  const index = Math.max(0, posts.findIndex(post => post.id === selectedId));
  const post = posts[index];

  async function decide(action: Decision) {
    if (!post || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setDecision(action);
    setError("");
    try {
      const response = await authenticatedFetch(`/api/admin/posts/${post.id}/${action}`, {
        method: action === "approve" ? "PATCH" : "DELETE",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) return setDenied(true);

      if (response.ok) {
        showAlert(action === "approve" ? "Post published on the map." : "Post rejected and deleted.", "success");
      } else if (response.status === 404) {
        showAlert("This post is no longer pending.", "info");
      } else if (action === "reject" && response.status === 503 &&
        (await response.json()).error === "Post hidden. Cleanup will be retried.") {
        showAlert("Post hidden. The server will retry deletion.", "warning");
      } else {
        throw new Error();
      }
      if (controller.signal.aborted) return;
      setPosts(previous => previous.filter(item => item.id !== post.id));
      select((posts[index + 1] ?? posts[index - 1])?.id);
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t confirm the decision. Refresh to check this post.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setDecision(undefined);
      }
    }
  }

  return { posts, post, index, select, load, decide, loading, more, denied, error, decision };
}
