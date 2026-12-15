import { Router } from "express";
import type { ChatController } from "../controllers/chat.controller.js";

export function createChatRouter(chatController: ChatController): Router {
  const router = Router();

  router.post("/completions", chatController.createCompletion);

  return router;
}
