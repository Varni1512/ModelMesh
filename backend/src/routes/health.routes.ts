import { Router } from "express";
import type { DatabaseService } from "../modules/database/database.service.js";
import type { RedisManager } from "../modules/redis/redis.manager.js";

export interface HealthDependencies {
  redisManager?: RedisManager;
  databaseService?: DatabaseService;
}

export function createHealthRouter(deps: HealthDependencies = {}): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const [redis, postgres] = await Promise.all([
      deps.redisManager ? deps.redisManager.checkHealth() : undefined,
      deps.databaseService ? deps.databaseService.checkHealth() : undefined,
    ]);

    res.status(200).json({
      success: true,
      message: "ModelMesh API is running",
      timestamp: new Date().toISOString(),
      services: {
        api: { status: "healthy" },
        ...(postgres
          ? {
              postgres: {
                status: postgres.status,
                ...(postgres.latencyMs !== undefined
                  ? { latencyMs: postgres.latencyMs }
                  : {}),
              },
            }
          : {}),
        ...(redis
          ? {
              redis: {
                status: redis.status,
                ...(redis.latencyMs !== undefined
                  ? { latencyMs: redis.latencyMs }
                  : {}),
              },
            }
          : {}),
      },
      ...(redis ? { redis } : {}),
    });
  });

  router.get("/ready", async (_req, res) => {
    const [redis, postgres] = await Promise.all([
      deps.redisManager ? deps.redisManager.checkHealth() : undefined,
      deps.databaseService ? deps.databaseService.checkHealth() : undefined,
    ]);

    const postgresReady = !postgres || postgres.status === "connected";
    const redisReady =
      !redis || !redis.enabled || redis.status === "connected";
    const ready = postgresReady && redisReady;

    res.status(ready ? 200 : 503).json({
      success: ready,
      ready,
      timestamp: new Date().toISOString(),
      services: {
        api: { status: "healthy" },
        ...(postgres ? { postgres } : {}),
        ...(redis ? { redis } : {}),
      },
    });
  });

  return router;
}

export default createHealthRouter();
