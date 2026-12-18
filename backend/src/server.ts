import app, { defaultDatabaseService, defaultRedisManager } from "./app.js";
import { env } from "./config/env.js";

async function bootstrap() {
  await Promise.all([
    defaultRedisManager.connect(),
    defaultDatabaseService.connect(),
  ]);

  const server = app.listen(env.port, () => {
    console.log(`ModelMesh running on port ${env.port}`);
    console.log(`Environment: ${env.nodeEnv}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await Promise.all([
        defaultRedisManager.disconnect(),
        defaultDatabaseService.disconnect(),
      ]);
      process.exit(0);
    });
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

void bootstrap();
