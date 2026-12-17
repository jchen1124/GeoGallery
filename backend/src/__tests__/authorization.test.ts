import express, { type RequestHandler } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import posts from "../routes/posts";
import bookmarks from "../routes/bookmarks";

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
vi.mock("../redis", () => ({ redisClient: { del: invalidate } }));
vi.mock("../middleware/rateLimit", () => ({
  uploadRateLimiter: ((_req, _res, next) => next()) satisfies RequestHandler,
}));

const app = express();
app.use(express.json());
app.use("/api/posts", posts);
app.use("/api/bookmarks", bookmarks);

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

describe("Post ownership", () => {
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
  it("ignores a forged owner in a bookmark body", async () => {
    database.mockResolvedValue(Response.json({ user_id: "alice", post_id: 12 }));
    await request(app).post("/api/bookmarks").set(auth)
      .send({ user_id: "bob", post_id: 12 }).expect(201);
    expect(await databaseRequest().json()).toEqual({ user_id: "alice", post_id: 12 });
  });

  it("only reads the signed-in user's bookmarks", async () => {
    database.mockResolvedValue(Response.json([{ posts: { id: 12 } }]));
    await request(app).get("/api/bookmarks?user_id=bob").set(auth).expect(200, [{ id: 12 }]);
    expect(new URL(databaseRequest().url).searchParams.get("user_id")).toBe("eq.alice");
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
