import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import * as dotenv from "dotenv";
import { chatController } from "./chat.controller";

dotenv.config({ path: "../../.env" });

export const app = new Elysia()
  .use(cors({
    origin: ["http://localhost:1116", "http://127.0.0.1:1116"],
    credentials: true,
  }))
  .get("/", () => ({ status: "ok", service: "image-task-api" }))
  .use(chatController)
  .listen(process.env.API_PORT || 1115);

export type App = typeof app;

console.log(`🚀 Image Task API running at ${app.server?.hostname}:${app.server?.port}`);
