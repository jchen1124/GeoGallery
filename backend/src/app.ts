import express from "express";
import cors from "cors";
import postsRoutes from "./routes/posts";
import geocodeRoutes from "./routes/geocode";
import bookmarksRoutes from "./routes/bookmarks";
import adminRoutes from "./routes/admin";

const app = express();
app.set("trust proxy", 1); // Trust first proxy for rate limiting
const allowedOrigins = [
  "https://mygeogallery.com",
  process.env.FRONTEND_URL,
].filter(Boolean) as string[];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }

      const isLocalViteOrigin = /^http:\/\/localhost:\d+$/.test(origin);
      const isAllowedOrigin = allowedOrigins.includes(origin);

      if (isLocalViteOrigin || isAllowedOrigin) {
        return callback(null, true);
      }

      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
); //allows different servers to communicate with each other
app.use(express.json());
app.use("/api/posts", postsRoutes);
app.use("/geocode", geocodeRoutes);
app.use("/api/bookmarks", bookmarksRoutes);
app.use("/api/admin", adminRoutes);

export default app;
