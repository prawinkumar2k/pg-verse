const { PrismaClient, Prisma } = require('@prisma/client');
module.exports = { db: new PrismaClient(), Prisma };
