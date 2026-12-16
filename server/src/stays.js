const { ApiError, audit, todayIST, propWhere, lockTenant } = require('./util');

async function openStay(client, user, tenantId) {
  const a = await client.allocation.findFirst({
    where: { tenantId, organizationId: user.organizationId, endedAt: null, bed: { room: { property: propWhere(user) } } },
    include: { bed: { include: { room: true } }, tenant: { include: { user: true } } },
  });
  if (!a) throw new ApiError(404, 'Active tenant not found');
  return a;
}

// Moves a tenant to another bed in the same property. Call inside a transaction.
async function transfer(t, user, tenantId, bedId) {
  await lockTenant(t, tenantId);
  const a = await openStay(t, user, tenantId);
  const bed = await t.bed.findFirst({ where: { id: bedId, organizationId: user.organizationId, room: { propertyId: a.bed.room.propertyId } }, include: { room: true } });
  if (!bed) throw new ApiError(404, 'Pick a bed in the same property');
  if (await t.booking.count({ where: { bedId: bed.id, status: 'held', expiresAt: { gt: new Date() } } })) throw new ApiError(409, 'That bed is held for a booking');
  await t.allocation.update({ where: { id: a.id }, data: { endedAt: new Date() } });
  // A monthly tenant takes the new room's rent. Daily and weekly stays keep their agreed rate and billing dates.
  const terms = a.cycle === 'monthly'
    ? { rent: bed.room.rent, startsOn: new Date(todayIST()) }
    : { rent: a.rent, startsOn: a.startsOn };
  await t.allocation.create({ data: { organizationId: a.organizationId, bedId: bed.id, tenantId, deposit: a.deposit, cycle: a.cycle, ...terms } });
  await audit(t, user, 'tenant.transfer', `${a.tenant.user.name}: ${a.bed.room.number}${a.bed.label} → ${bed.room.number}${bed.label}`);
}

const conflict = (e) => {
  if (e.code === 'P2002' || e.code === 'P2034') throw new ApiError(409, 'That bed is already occupied');
  throw e;
};

module.exports = { openStay, transfer, conflict };
