import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PERMISSION_CATALOGUE } from '../src/auth/auth.constants';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  for (const { resource, actions } of PERMISSION_CATALOGUE) {
    for (const action of actions) {
      const name = `${resource}:${action}`;
      await prisma.permission.upsert({
        where: { name },
        update: {},
        create: { name, resource, action, description: `${action} on ${resource}` },
      });
    }
  }

  const slug = process.env.SEED_TENANT_SLUG ?? 'demo';
  let tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: {
        name: process.env.SEED_TENANT_NAME ?? 'Demo CRM',
        slug,
        status: 'ACTIVE',
        plan: 'demo',
      },
    });
  }

  const allPermissions = await prisma.permission.findMany({ select: { id: true, name: true } });
  const adminRole = await prisma.role.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'ADMIN' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'ADMIN',
      isSystem: true,
      description: 'Full unrestricted access',
      permissions: { connect: allPermissions.map((permission) => ({ id: permission.id })) },
    },
  });
  await prisma.role.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: 'VIEWER' } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: 'VIEWER',
      isSystem: true,
      description: 'Read-only access',
      permissions: {
        connect: allPermissions.filter((permission) => permission.name.endsWith(':read')).map((p) => ({ id: p.id })),
      },
    },
  });

  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.local';
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'Admin123!';
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    update: { passwordHash },
    create: {
      tenantId: tenant.id,
      email,
      passwordHash,
      firstName: 'Demo',
      lastName: 'Admin',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      roles: { connect: [{ id: adminRole.id }] },
    },
  });

  const pipelineCount = await prisma.pipeline.count({ where: { tenantId: tenant.id } });
  if (!pipelineCount) {
    await prisma.pipeline.create({
      data: {
        tenantId: tenant.id,
        name: 'Default Sales Pipeline',
        isDefault: true,
        stages: {
          create: [
            { tenantId: tenant.id, name: 'Prospecting', position: 0, probability: 10 },
            { tenantId: tenant.id, name: 'Qualification', position: 1, probability: 25 },
            { tenantId: tenant.id, name: 'Proposal', position: 2, probability: 50 },
            { tenantId: tenant.id, name: 'Negotiation', position: 3, probability: 75 },
            { tenantId: tenant.id, name: 'Closed Won', position: 4, probability: 100, isClosed: true, isWon: true },
            { tenantId: tenant.id, name: 'Closed Lost', position: 5, probability: 0, isClosed: true },
          ],
        },
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(`Seed complete. Tenant: ${slug}, admin: ${email}. Set SEED_ADMIN_PASSWORD explicitly before seeding outside local development.`);
}

void main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
