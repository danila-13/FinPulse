/** Public Telegram demo guard: serve the app and read-only server functions only. */
import { createError, defineEventHandler, setResponseHeader } from "h3";

export default defineEventHandler((event) => {
  if (process.env.FINPULSE_DEMO_READONLY !== "1") return;

  const path = event.path.split("?", 1)[0] ?? "";
  if (
    path.startsWith("/api/auth/") ||
    path.startsWith("/admin") ||
    path.startsWith("/scripts/") ||
    path.startsWith("/.local/") ||
    path.startsWith("/.secrets/") ||
    path.startsWith("/.git/") ||
    path === "/.env" ||
    path.startsWith("/.env.")
  ) {
    throw createError({ statusCode: 404, statusMessage: "Not Found" });
  }

  const method = event.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    throw createError({ statusCode: 405, statusMessage: "Read-only demo" });
  }
});
