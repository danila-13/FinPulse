import { authMiddleware } from "@/lib/auth/middleware";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { command } from "./customer";
export const publicReviews = createServerFn({ method: "GET" })
  .inputValidator(z.string().max(100))
  .handler(async ({ data }) => (await import("./reviews.server")).published(data));
export const reviewAction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .inputValidator(command)
  .handler(async ({ context, data }) =>
    (await import("./reviews.server")).perform(context.userId, data),
  );
