import 'dotenv/config';
import { getPrismaClient } from '../src/db/prisma.js';
import { withPlatformContext } from '../src/db/tenantContext.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { DEFAULT_SAAS_HOME_CONTENT } from '../src/modules/platform/defaultSaasContent.js';

const DEFAULT_PLANS = [
  {
    name: 'Starter',
    slug: 'starter',
    description: 'Ideal for single-floor reading rooms up to 60 seats.',
    monthlyPrice: '999.00',
    yearlyPrice: '9990.00',
    currency: 'INR',
    maxSeats: 60,
    maxFloors: 1,
    customDomain: false,
    whatsappApi: false,
    sortOrder: 1,
    features: ['Visual Floor Plan', 'Dynamic Shifts', 'Student & Fee Management', 'Subdomain Website'],
  },
  {
    name: 'Growth',
    slug: 'growth',
    description: 'Built for multi-floor study libraries with WhatsApp reminders & custom domain.',
    monthlyPrice: '1999.00',
    yearlyPrice: '19990.00',
    currency: 'INR',
    maxSeats: 250,
    maxFloors: 4,
    customDomain: true,
    whatsappApi: true,
    sortOrder: 2,
    features: ['Up to 250 Seats', '4 Floors', 'Custom Domain + SSL', 'WhatsApp Reminders', 'PDF Receipts'],
  },
  {
    name: 'Enterprise',
    slug: 'enterprise',
    description: 'Unlimited capacity for large library complexes.',
    monthlyPrice: '3999.00',
    yearlyPrice: '39990.00',
    currency: 'INR',
    maxSeats: 2000,
    maxFloors: 15,
    customDomain: true,
    whatsappApi: true,
    sortOrder: 3,
    features: ['Up to 2000 Seats', '15 Floors', 'Priority Support', 'Custom Domain + SSL', 'Full Analytics'],
  },
];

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
    for (const plan of DEFAULT_PLANS) {
      await tx.subscriptionPlan.upsert({
        where: { slug: plan.slug },
        update: {
          name: plan.name,
          description: plan.description,
          monthlyPrice: plan.monthlyPrice,
          yearlyPrice: plan.yearlyPrice,
          maxSeats: plan.maxSeats,
          maxFloors: plan.maxFloors,
          customDomain: plan.customDomain,
          whatsappApi: plan.whatsappApi,
          sortOrder: plan.sortOrder,
          features: plan.features,
          isActive: true,
        },
        create: plan,
      });
    }

    await tx.saasCmsPage.upsert({
      where: { slug: 'home' },
      update: {},
      create: {
        slug: 'home',
        title: 'LibraryPilot Home',
        pageType: 'HOME_CONFIG',
        sortOrder: 0,
        seoTitle: 'LibraryPilot — Smart Study Library Management SaaS',
        seoDesc:
          'Manage Seats, Students, Fees, Attendance and Your Own Library Website – All From One Powerful Platform.',
        content: DEFAULT_SAAS_HOME_CONTENT as unknown as object,
        isPublished: true,
      },
    });

    await tx.saasCmsPage.upsert({
      where: { slug: 'about-us' },
      update: {},
      create: {
        slug: 'about-us',
        title: 'About LibraryPilot',
        pageType: 'CUSTOM_PAGE',
        sortOrder: 1,
        content: {
          summary: DEFAULT_SAAS_HOME_CONTENT.about.body,
          highlights: DEFAULT_SAAS_HOME_CONTENT.about.highlights,
        },
        isPublished: true,
      },
    });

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

  console.log(`Seeded Supreme Admin (${admin.email}) and ${DEFAULT_PLANS.length} subscription plans.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
