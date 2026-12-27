import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// Keep CLI credentials in memory. Never inherit the hosted database or bucket.
const local = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
}));
const api = "http://127.0.0.1:54321";
const site = "http://127.0.0.1:3000";
const bucket = "geogallery-local";
const email = "reviewer@geogallery.test";
if (local.API_URL !== api || local.STORAGE_S3_URL !== api + "/storage/v1/s3" ||
    !local.SERVICE_ROLE_KEY || !local.ANON_KEY || !local.S3_PROTOCOL_ACCESS_KEY_ID ||
    !local.S3_PROTOCOL_ACCESS_KEY_SECRET || !local.S3_PROTOCOL_REGION) {
  throw new Error("Expected local Supabase Auth and S3 on 127.0.0.1:54321. Check supabase status.");
}

const client = createClient(api, local.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: buckets, error } = await client.storage.listBuckets();
if (error) throw error;
const existing = buckets.find(item => item.name === bucket);
if (existing?.public) throw new Error("The local review bucket must be private.");
if (!existing) {
  const result = await client.storage.createBucket(bucket, { public: false });
  if (result.error) throw result.error;
}

async function localReviewer() {
  const { data, error } = await client.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const user = data.users.find(item => item.email === email);
  if (user) {
    if (!user.app_metadata.local_reviewer) throw new Error("Local reviewer email already in use.");
    return user.id;
  }
  const created = await client.auth.admin.createUser({
    email, email_confirm: true, password: randomUUID(),
    app_metadata: { local_reviewer: true },
    user_metadata: { full_name: "Local Reviewer" },
  });
  if (created.error) throw created.error;
  return created.data.user.id;
}

const adminId = await localReviewer();
const backend = spawn("./node_modules/.bin/ts-node-dev", ["--respawn", "src/index.ts"], {
  cwd: "backend",
  stdio: "inherit",
  env: {
    ...process.env,
    PORT: "3002",
    FRONTEND_URL: site,
    REDIS_URL: "redis://127.0.0.1:6379/14",
    VITE_SUPABASE_URL: api,
    SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY,
    ADMIN_USER_ID: adminId,
    GEOGALLERY_LOCAL: "1",
    AWS_ACCESS_KEY_ID: local.S3_PROTOCOL_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: local.S3_PROTOCOL_ACCESS_KEY_SECRET,
    AWS_REGION: local.S3_PROTOCOL_REGION,
    AWS_S3_BUCKET: bucket,
  },
});
const frontend = spawn("vite", ["--host", "127.0.0.1", "--port", "3000", "--strictPort"], {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_SUPABASE_URL: api,
    VITE_SUPABASE_KEY: local.ANON_KEY,
    VITE_API_URL: "http://127.0.0.1:3002",
    VITE_LOCAL_REVIEWER: email,
  },
});
console.log("Local dashboard:", site + "/admin", "• Local inbox: http://127.0.0.1:54324");

for (const child of [backend, frontend]) {
  child.on("exit", code => {
    if (code) process.exitCode = code;
    if (child === frontend) backend.kill();
    else frontend.kill();
  });
}
