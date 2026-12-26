import express, { type RequestHandler } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../routes/admin";
import posts from "../routes/posts";
import bookmarks from "../routes/bookmarks";
import { retryRejectedPosts } from "../services/rejectedPosts";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const { database, getUser, send, invalidate } = vi.hoisted(() => ({
  database: vi.fn<typeof fetch>(),
  getUser: vi.fn(),
  send: vi.fn(),
  invalidate: vi.fn(),
}));

// Exercise the real Supabase query builder, intercepting requests before the network.
vi.mock("../db", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient("https://example.invalid", "test-only", {
    global: { fetch: database },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  supabase.auth.getUser = getUser;
  return { supabase };
});
vi.mock("../s3", () => ({ s3: { send }, bucketName: "test-bucket" }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn() }));
vi.mock("../redis", () => ({ redisClient: { del: invalidate } }));
vi.mock("../middleware/rateLimit", () => ({
  uploadRateLimiter: ((_req, _res, next) => next()) satisfies RequestHandler,
}));

const app = express();
app.use(express.json());
app.use("/api/posts", posts);
app.use("/api/bookmarks", bookmarks);
app.use("/api/admin", admin);

const auth = { Authorization: "Bearer test-session" };

function databaseRequest() {
  expect(database).toHaveBeenCalledTimes(1);
  const [url, init] = database.mock.calls[0];
  return new Request(url, init);
}

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "alice" } }, error: null });
});

describe("Protected API requests", () => {
  it.each([
    ["get", "/api/admin/me"],
    ["post", "/api/posts"],
    ["delete", "/api/posts/12"],
    ["get", "/api/bookmarks"],
    ["post", "/api/bookmarks"],
    ["delete", "/api/bookmarks/12"],
  ] as const)("rejects %s %s without a token", async (method, path) => {
    await request(app)[method](path).expect(401);
    expect(getUser).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects malformed credentials before consulting Supabase", async () => {
    await request(app).get("/api/bookmarks").set("Authorization", "Basic abc").expect(401);
    expect(getUser).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
  });

  it("rejects an expired session before deleting anything", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { status: 403 } });
    await request(app).delete("/api/posts/12").set(auth).expect(401);
    expect(getUser).toHaveBeenCalledWith("test-session");
    expect(database).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("fails closed when Supabase Auth is unavailable", async () => {
    getUser.mockRejectedValue(new Error("offline"));
    await request(app).get("/api/bookmarks").set(auth).expect(503);
    expect(database).not.toHaveBeenCalled();
  });
});

describe("Admin access", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows the verified administrator without disclosing their ID", async () => {
    vi.stubEnv("ADMIN_USER_ID", "alice");
    await request(app).get("/api/admin/me").set(auth)
      .expect("Cache-Control", "no-store")
      .expect(200, { isAdmin: true });
    expect(getUser).toHaveBeenCalledWith("test-session");
  });

  it("rejects another user even if they supply the admin ID", async () => {
    vi.stubEnv("ADMIN_USER_ID", "bob");
    await request(app).get("/api/admin/me?user_id=bob&isAdmin=true").set(auth)
      .expect(403, { error: "Administrator access required" });
  });

  it.each([undefined, "   "])("denies access when ADMIN_USER_ID is %s", async (id) => {
    vi.stubEnv("ADMIN_USER_ID", id);
    await request(app).get("/api/admin/me").set(auth).expect(403);
  });
});

describe("Admin post review", () => {
  const post = { id: 12, image_url: "photo.jpg" };
  beforeEach(() => {
    vi.stubEnv("ADMIN_USER_ID", "alice");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["get", "/api/admin/posts/pending"],
    ["patch", "/api/admin/posts/12/approve"],
    ["delete", "/api/admin/posts/12/reject"],
  ] as const)("protects %s %s before accessing data", async (method, path) => {
    await request(app)[method](path).expect(401);
    vi.stubEnv("ADMIN_USER_ID", "bob");
    await request(app)[method](path).set(auth).expect(403);
    expect(database).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it("lists only pending posts with short-lived uncached previews", async () => {
    database.mockResolvedValue(Response.json([{ ...post, description: "Tokyo" }]));
    vi.mocked(getSignedUrl).mockResolvedValue("https://preview.test/image");
    await request(app).get("/api/admin/posts/pending?after=11").set(auth)
      .expect("Cache-Control", "no-store")
      .expect(200, [{ id: 12, description: "Tokyo", imageUrl: "https://preview.test/image" }]);
    const filters = new URL(databaseRequest().url).searchParams;
    expect(filters.get("status")).toBe("eq.pending");
    expect(filters.get("id")).toBe("gt.11");
    expect(filters.get("order")).toBe("id.asc");
    expect(filters.get("limit")).toBe("50");
    expect(getSignedUrl).toHaveBeenCalledWith(
      expect.anything(), expect.any(GetObjectCommand), { expiresIn: 300 },
    );
    expect(vi.mocked(getSignedUrl).mock.calls[0][1].input).toMatchObject({
      Bucket: "test-bucket", Key: "photo.jpg",
    });
  });

  it.each([
    ["get", "/api/admin/posts/pending?after=abc"],
    ["patch", "/api/admin/posts/0/approve"],
    ["delete", "/api/admin/posts/1e2/reject"],
  ] as const)("rejects invalid IDs in %s %s", async (method, path) => {
    await request(app)[method](path).set(auth).expect(400);
    expect(database).not.toHaveBeenCalled();
  });

  it("approves a pending post in one conditional update", async () => {
    const approved = { id: 12, status: "approved" };
    database.mockResolvedValue(Response.json([approved]));
    await request(app).patch("/api/admin/posts/12/approve").set(auth).expect(200, approved);
    const update = databaseRequest();
    const filters = new URL(update.url).searchParams;
    expect(update.method).toBe("PATCH");
    expect(filters.get("id")).toBe("eq.12");
    expect(filters.get("status")).toBe("eq.pending");
    expect(await update.json()).toEqual({ status: "approved" });
    expect(send).not.toHaveBeenCalled();
  });

  it.each([["patch", "approve"], ["delete", "reject"]] as const)(
    "does not %s an already approved or absent post via %s",
    async (method, action) => {
      database.mockResolvedValue(Response.json([]));
      await request(app)[method](`/api/admin/posts/12/${action}`).set(auth).expect(404);
      expect(database).toHaveBeenCalledTimes(1);
      expect(send).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
    },
  );

  it("hides the rejected post before removing the image, cache and row", async () => {
    database.mockResolvedValueOnce(Response.json([post]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await request(app).delete("/api/admin/posts/12/reject").set(auth)
      .send({ image_url: "other.jpg" }).expect(200, { success: true });
    const claim = new Request(...database.mock.calls[0]);
    const filters = new URL(claim.url).searchParams;
    expect(claim.method).toBe("PATCH");
    expect(filters.get("status")).toBe("in.(pending,deleting)");
    expect(filters.get("id")).toBe("eq.12");
    expect(await claim.json()).toEqual({ status: "deleting" });
    expect(send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: "test-bucket", Key: "photo.jpg" });
    expect(invalidate).toHaveBeenCalledWith("s3:signed-url:v1:photo.jpg");
    const removal = new Request(...database.mock.calls[1]);
    expect(removal.method).toBe("DELETE");
    expect(new URL(removal.url).searchParams.get("status")).toBe("eq.deleting");
    expect(new URL(removal.url).searchParams.get("id")).toBe("eq.12");
    expect(invalidate.mock.invocationCallOrder[0]).toBeLessThan(database.mock.invocationCallOrder[1]);
  });

  it("retains the key after S3 failure and finishes cleanup on retry", async () => {
    database.mockResolvedValueOnce(Response.json([post]));
    send.mockRejectedValueOnce(new Error("offline"));
    await request(app).delete("/api/admin/posts/12/reject").set(auth).expect(503);
    expect(database).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();

    database.mockResolvedValueOnce(Response.json([post]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await retryRejectedPosts();
    const retry = new URL(database.mock.calls[1][0].toString());
    expect(retry.searchParams.get("status")).toBe("eq.deleting");
    expect(send).toHaveBeenCalledTimes(2);
    expect(new Request(...database.mock.calls[2]).method).toBe("DELETE");
  });
});

describe("Post ownership", () => {
  it.each(["/api/posts", "/api/posts?user_id=alice"])(
    "only requests approved posts for %s, even for the uploader",
    async (path) => {
      database.mockResolvedValue(Response.json([]));
      await request(app).get(path).set(auth).expect(200, []);
      const filters = new URL(databaseRequest().url).searchParams;
      expect(filters.get("status")).toBe("eq.approved");
      expect(filters.get("user_id")).toBe(path.includes("?") ? "eq.alice" : null);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("uses the verified identity for both the upload key and post owner", async () => {
    database.mockResolvedValue(new Response(null, { status: 201 }));
    await request(app).post("/api/posts").set(auth)
      .field("user_id", "bob").field("latitude", "40").field("longitude", "-74")
      .attach("image", Buffer.from("photo"), "photo.jpg").expect(201);
    const row = await databaseRequest().json();
    expect(row.user_id).toBe("alice");
    expect(row.image_url).toMatch(/^alice-/);
    expect(send.mock.calls[0][0].input.Key).toBe(row.image_url);
  });

  it("restricts deletion to the owner and leaves unmatched images alone", async () => {
    database.mockResolvedValue(Response.json([]));
    await request(app).delete("/api/posts/12?user_id=bob").set(auth).expect(404);
    const req = databaseRequest();
    const filters = new URL(req.url).searchParams;
    expect(req.method).toBe("DELETE");
    expect(filters.get("id")).toBe("eq.12");
    expect(filters.get("status")).toBe("neq.deleting");
    expect(filters.get("user_id")).toBe("eq.alice");
    expect(send).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("cleans up only the image returned by the successful owner delete", async () => {
    database.mockResolvedValue(Response.json([{ image_url: "alice.jpg" }]));
    await request(app).delete("/api/posts/12").set(auth).expect(200);
    expect(send.mock.calls[0][0].input.Key).toBe("alice.jpg");
    expect(invalidate).toHaveBeenCalledWith("s3:signed-url:v1:alice.jpg");
  });
});

describe("Bookmark ownership", () => {
  it("only bookmarks an approved post and ignores a forged owner", async () => {
    database.mockResolvedValueOnce(Response.json([{ id: 12 }]))
      .mockResolvedValueOnce(Response.json({ user_id: "alice", post_id: 12 }));
    await request(app).post("/api/bookmarks").set(auth)
      .send({ user_id: "bob", post_id: 12 }).expect(201);
    expect(database).toHaveBeenCalledTimes(2);
    const insert = new Request(...database.mock.calls[1]);
    expect(insert.method).toBe("POST");
    expect(await insert.json()).toEqual({ user_id: "alice", post_id: 12 });
  });

  it("does not reveal or bookmark a pending or missing post", async () => {
    database.mockResolvedValue(Response.json([]));
    await request(app).post("/api/bookmarks").set(auth)
      .send({ post_id: 12 }).expect(404, { error: "Post not found" });
    const lookup = databaseRequest();
    const url = new URL(lookup.url);
    expect(lookup.method).toBe("GET");
    expect(url.pathname).toBe("/rest/v1/posts");
    expect(url.searchParams.get("id")).toBe("eq.12");
    expect(url.searchParams.get("status")).toBe("eq.approved");
  });

  it("does not create a bookmark if the approval check fails", async () => {
    database.mockResolvedValue(Response.json({ message: "failed" }, { status: 400 }));
    await request(app).post("/api/bookmarks").set(auth)
      .send({ post_id: 12 }).expect(500, { error: "Failed to verify post" });
    expect(database).toHaveBeenCalledTimes(1);
  });

  it("only reads the signed-in user's bookmarks for approved posts", async () => {
    database.mockResolvedValue(Response.json([{ posts: { id: 12 } }]));
    await request(app).get("/api/bookmarks?user_id=bob").set(auth).expect(200, [{ id: 12 }]);
    const filters = new URL(databaseRequest().url).searchParams;
    expect(filters.get("user_id")).toBe("eq.alice");
    expect(filters.get("select")).toBe("posts!inner(*)");
    expect(filters.get("posts.status")).toBe("eq.approved");
  });

  it("limits bookmark deletion to both the post and the signed-in user", async () => {
    database.mockResolvedValue(new Response(null, { status: 204 }));
    await request(app).delete("/api/bookmarks/12?user_id=bob").set(auth).expect(200);
    const req = databaseRequest();
    const filters = new URL(req.url).searchParams;
    expect(req.method).toBe("DELETE");
    expect(filters.get("user_id")).toBe("eq.alice");
    expect(filters.get("post_id")).toBe("eq.12");
  });
});
