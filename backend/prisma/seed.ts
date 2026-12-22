import { PrismaClient } from "@prisma/client";
import { PasswordService } from "../src/modules/auth/password.service.js";

const prisma = new PrismaClient();
const passwordService = new PasswordService();

async function main() {
  const tenant = await prisma.tenant.upsert({
    where: { slug: "modelmesh-dev" },
    update: {},
    create: {
      name: "ModelMesh Development",
      slug: "modelmesh-dev",
      status: "ACTIVE",
    },
  });

  await prisma.user.upsert({
    where: {
      tenantId_email: {
        tenantId: tenant.id,
        email: "dev-owner@modelmesh.local",
      },
    },
    update: {},
    create: {
      tenantId: tenant.id,
      email: "dev-owner@modelmesh.local",
      name: "Dev Owner",
      role: "OWNER",
      status: "ACTIVE",
    },
  });

  for (const provider of ["GROQ", "OPENAI", "GEMINI", "ANTHROPIC"] as const) {
    await prisma.providerConfiguration.upsert({
      where: {
        tenantId_provider: {
          tenantId: tenant.id,
          provider,
        },
      },
      update: {},
      create: {
        tenantId: tenant.id,
        provider,
        mode: "MANAGED",
        encryptedCredentials: null,
        status: "ACTIVE",
      },
    });
  }

  console.log(`Seeded development tenant '${tenant.slug}' (${tenant.id}).`);

  if (process.env.NODE_ENV !== "production") {
    const demoTenant = await prisma.tenant.upsert({
      where: { slug: "modelmesh-demo" },
      update: {},
      create: {
        name: "ModelMesh Demo Workspace",
        slug: "modelmesh-demo",
        status: "ACTIVE",
      },
    });

    const demoPasswordHash = await passwordService.hash("ModelMesh@Demo2026");

    await prisma.user.upsert({
      where: {
        tenantId_email: {
          tenantId: demoTenant.id,
          email: "demo@modelmesh.dev",
        },
      },
      update: {
        passwordHash: demoPasswordHash,
        role: "OWNER",
        status: "ACTIVE",
      },
      create: {
        tenantId: demoTenant.id,
        email: "demo@modelmesh.dev",
        name: "Demo Owner",
        role: "OWNER",
        status: "ACTIVE",
        passwordHash: demoPasswordHash,
      },
    });

    for (const provider of ["GROQ", "OPENAI", "GEMINI", "ANTHROPIC"] as const) {
      await prisma.providerConfiguration.upsert({
        where: {
          tenantId_provider: {
            tenantId: demoTenant.id,
            provider,
          },
        },
        update: {},
        create: {
          tenantId: demoTenant.id,
          provider,
          mode: "MANAGED",
          encryptedCredentials: null,
          status: "ACTIVE",
        },
      });
    }

    console.log(`Seeded demo account 'demo@modelmesh.dev' in '${demoTenant.slug}'.`);
  } else {
    console.log("Skipping demo account seed in production environment.");
  }

  await prisma.wallet.upsert({
    where: { tenantId: tenant.id },
    update: {},
    create: {
      tenantId: tenant.id,
      balanceMicroUsd: 0n,
      reservedMicroUsd: 0n,
      currency: "USD",
      lowBalanceThresholdMicroUsd: 0n,
    },
  });

  // Deactivate any previously seeded paid plans during Free Beta
  await prisma.billingPlan.updateMany({
    where: {
      code: { in: ["FREE", "DEVELOPER", "PRO", "ENTERPRISE"] },
    },
    data: { isActive: false },
  });

  // Single active Free Beta plan (no paid tiers or checkout)
  await prisma.billingPlan.upsert({
    where: { code: "FREE_BETA" },
    update: {
      name: "Free Beta",
      monthlyPriceMicroUsd: 0n,
      includedCreditsMicroUsd: 0n,
      requestsPerMinute: 60,
      features: {
        byok: true,
        managed: true,
        analytics: "standard",
        fallback: true,
        freeBeta: true,
        paymentRequired: false,
      },
      isActive: true,
    },
    create: {
      code: "FREE_BETA",
      name: "Free Beta",
      monthlyPriceMicroUsd: 0n,
      includedCreditsMicroUsd: 0n,
      requestsPerMinute: 60,
      features: {
        byok: true,
        managed: true,
        analytics: "standard",
        fallback: true,
        freeBeta: true,
        paymentRequired: false,
      },
      isActive: true,
    },
  });

  const defaultPricing = [
    {
      provider: "GROQ" as const,
      model: "llama-3.1-8b-instant",
      inputPricePerMillionMicroUsd: 50_000n,
      outputPricePerMillionMicroUsd: 80_000n,
      cachedInputPricePerMillionMicroUsd: 25_000n,
    },
    {
      provider: "GROQ" as const,
      model: "llama-3.3-70b-versatile",
      inputPricePerMillionMicroUsd: 590_000n,
      outputPricePerMillionMicroUsd: 790_000n,
      cachedInputPricePerMillionMicroUsd: 295_000n,
    },
    {
      provider: "GROQ" as const,
      model: "openai/gpt-oss-20b",
      inputPricePerMillionMicroUsd: 75_000n,
      outputPricePerMillionMicroUsd: 300_000n,
      cachedInputPricePerMillionMicroUsd: 37_500n,
    },
    {
      provider: "OPENAI" as const,
      model: "gpt-4o-mini",
      inputPricePerMillionMicroUsd: 150_000n,
      outputPricePerMillionMicroUsd: 600_000n,
      cachedInputPricePerMillionMicroUsd: 75_000n,
    },
    {
      provider: "OPENAI" as const,
      model: "gpt-4o",
      inputPricePerMillionMicroUsd: 2_500_000n,
      outputPricePerMillionMicroUsd: 10_000_000n,
      cachedInputPricePerMillionMicroUsd: 1_250_000n,
    },
    {
      provider: "GEMINI" as const,
      model: "gemini-2.0-flash",
      inputPricePerMillionMicroUsd: 100_000n,
      outputPricePerMillionMicroUsd: 400_000n,
      cachedInputPricePerMillionMicroUsd: 25_000n,
    },
    {
      provider: "GEMINI" as const,
      model: "gemini-3-flash-preview",
      inputPricePerMillionMicroUsd: 100_000n,
      outputPricePerMillionMicroUsd: 400_000n,
      cachedInputPricePerMillionMicroUsd: 25_000n,
    },
    {
      provider: "ANTHROPIC" as const,
      model: "claude-3-5-haiku-latest",
      inputPricePerMillionMicroUsd: 800_000n,
      outputPricePerMillionMicroUsd: 4_000_000n,
      cachedInputPricePerMillionMicroUsd: 80_000n,
    },
    {
      provider: "ANTHROPIC" as const,
      model: "claude-sonnet-4-20250514",
      inputPricePerMillionMicroUsd: 3_000_000n,
      outputPricePerMillionMicroUsd: 15_000_000n,
      cachedInputPricePerMillionMicroUsd: 300_000n,
    },
  ];

  const pricingVersion = "2026-12-v1";
  for (const entry of defaultPricing) {
    await prisma.providerPricing.upsert({
      where: {
        provider_model_version: {
          provider: entry.provider,
          model: entry.model,
          version: pricingVersion,
        },
      },
      update: {
        inputPricePerMillionMicroUsd: entry.inputPricePerMillionMicroUsd,
        outputPricePerMillionMicroUsd: entry.outputPricePerMillionMicroUsd,
        cachedInputPricePerMillionMicroUsd: entry.cachedInputPricePerMillionMicroUsd,
        isActive: true,
      },
      create: {
        ...entry,
        version: pricingVersion,
        currency: "USD",
        isActive: true,
      },
    });
  }

  console.log("Seeded default billing plans and provider pricing.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
