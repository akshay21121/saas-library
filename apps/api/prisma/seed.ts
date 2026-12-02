import 'dotenv/config';
import { getPrismaClient } from '../src/db/prisma.js';
import { withPlatformContext } from '../src/db/tenantContext.js';
import { hashPassword } from '../src/modules/auth/password.js';

async function main() {
  const email = process.env.SUPREME_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPREME_ADMIN_PASSWORD;
  const name = process.env.SUPREME_ADMIN_NAME?.trim() || 'Supreme Admin';

  if (!email || !password) {
    throw new Error(
      'SUPREME_ADMIN_EMAIL and SUPREME_ADMIN_PASSWORD must be set in environment to seed Supreme Admin.',
    );
  }

  const prisma = getPrismaClient();
  const passwordHash = await hashPassword(password);

  const admin = await withPlatformContext(async (tx) => {
    return tx.user.upsert({
      where: { email },
      update: {
        name,
        passwordHash,
        isActive: true,
        activatedAt: new Date(),
      },
      create: {
        email,
        name,
        role: 'SUPREME_ADMIN',
        tenantId: null,
        passwordHash,
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }, prisma);

  console.log(`Seeded Supreme Admin: ${admin.email} (${admin.id})`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
