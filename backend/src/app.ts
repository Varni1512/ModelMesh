import express from "express";
import cors from "cors";
import helmet from "helmet";
import healthRoutes from "./routes/health.routes.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { ChatController } from "./controllers/chat.controller.js";
import { ChatService } from "./services/chat.service.js";
import { createDefaultProviderRegistry } from "./services/providers/provider-registry.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";

export interface AppDependencies {
  chatService?: ChatService;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  const chatService =
    deps.chatService ?? new ChatService(createDefaultProviderRegistry());
  const chatController = new ChatController(chatService);

  app.use("/api/v1/health", healthRoutes);
  app.use("/api/v1/chat", createChatRouter(chatController));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
