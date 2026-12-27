import { useEffect, useState } from "react";
import { authenticatedFetch } from "../lib/api";

type Access = "allowed" | "denied" | "error";

export function useAdminAccess(userId?: string) {
  const [result, setResult] = useState<{ id: string; access: Access }>();

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const check = async () => {
      let access: Access = "error";
      try {
        const response = await authenticatedFetch("/api/admin/me", {
          signal: controller.signal,
        });
        if (response.ok && (await response.json()).isAdmin === true) access = "allowed";
        if (response.status === 401 || response.status === 403) access = "denied";
      } catch {
        // A failed check must never grant access.
      }
      if (!controller.signal.aborted) setResult({ id: userId, access });
    };
    void check();
    return () => controller.abort();
  }, [userId]);

  return userId && result?.id === userId ? result.access : "checking";
}
