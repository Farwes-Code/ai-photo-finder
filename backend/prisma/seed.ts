import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@aiphotofinder.local';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123456';
  const visitorEmail = process.env.SEED_VISITOR_EMAIL ?? 'visitor@aiphotofinder.local';
  const visitorPassword = process.env.SEED_VISITOR_PASSWORD ?? 'Visitor@123456';

  const adminHash = await bcrypt.hash(adminPassword, 12);
  const visitorHash = await bcrypt.hash(visitorPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: 'System Admin',
      email: adminEmail,
      passwordHash: adminHash,
      role: UserRole.ADMIN,
    },
  });

  await prisma.user.upsert({
    where: { email: visitorEmail },
    update: {},
    create: {
      name: 'Event Visitor',
      email: visitorEmail,
      passwordHash: visitorHash,
      role: UserRole.USER,
    },
  });

  console.log(`Seeded admin (${admin.email}) and visitor (${visitorEmail})`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
