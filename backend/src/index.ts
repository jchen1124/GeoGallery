import {connectRedis} from "./redis";

const PORT = Number(process.env.PORT) || 3001;

const startServer = async () => {
  await connectRedis();
  console.log("Connected to Redis");

  const { default: app } = await import("./app");
  const { startRejectionCleanup } = await import("./services/rejectedPosts");

  const host = process.env.GEOGALLERY_LOCAL === "1" ? "127.0.0.1" : undefined;
  app.listen({ port: PORT, host }, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    startRejectionCleanup();
  });
};

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
