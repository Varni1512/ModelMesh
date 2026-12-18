import { Router } from "express";
import type { RedisManager } from "../modules/redis/redis.manager.js";

export function createHealthRouter(redisManager?: RedisManager): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const redis = redisManager ? await redisManager.checkHealth() : undefined;

    res.status(200).json({
      success: true,
      message: "ModelMesh API is running",
      timestamp: new Date().toISOString(),
      ...(redis ? { redis } : {}),
    });
  });

  return router;
}

export default createHealthRouter();
