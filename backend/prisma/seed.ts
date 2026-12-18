import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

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
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
