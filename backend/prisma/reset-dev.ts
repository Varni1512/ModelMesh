import { PrismaClient } from "@prisma/client";
import { createClient } from "redis";

const nodeEnv = (process.env.NODE_ENV ?? "development").trim().toLowerCase();
if (nodeEnv === "production") {
  console.error("REFUSED: reset-dev.ts cannot run when NODE_ENV=production.");
  process.exit(1);
}

const prisma = new PrismaClient();

async function resetDevelopmentData() {
  console.log(`Running controlled development data reset (NODE_ENV=${nodeEnv})...`);

  await prisma.$transaction([
    prisma.usageRecord.deleteMany(),
    prisma.requestLog.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.apiKey.deleteMany(),
    prisma.providerConfiguration.deleteMany(),
    prisma.walletTransaction.deleteMany(),
    prisma.wallet.deleteMany(),
    prisma.subscription.deleteMany(),
    prisma.paymentOrder.deleteMany(),
    prisma.user.deleteMany(),
    prisma.tenant.deleteMany(),
  ]);

  const redisUrl = process.env.REDIS_URL?.trim() || "redis://localhost:6379";
  if ((process.env.REDIS_ENABLED ?? "true").toLowerCase() !== "false") {
    const redis = createClient({ url: redisUrl });
    try {
      await redis.connect();
      const quotaKeys = await redis.keys("mm:quota:*");
      const cacheKeys = await redis.keys("mm:cache:*");
      const allKeys = [...quotaKeys, ...cacheKeys];
      if (allKeys.length > 0) {
        await redis.del(allKeys);
      }
      console.log(`Cleared ${allKeys.length} Redis quota/cache key(s).`);
    } catch {
      console.warn("Redis unavailable during reset; skipped Redis key cleanup.");
    } finally {
      await redis.quit().catch(() => undefined);
    }
  }

  console.log("Development data reset complete. Schema, migrations, plans, and pricing preserved.");
}

resetDevelopmentData()
  .catch((err) => {
    console.error("Reset failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
