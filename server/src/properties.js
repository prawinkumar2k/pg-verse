const { z } = require('zod');
const { audit } = require('./util');

const propertyFields = {
  name: z.string().trim().min(2, 'Enter the PG name'), city: z.string().trim().min(2, 'Enter the city'),
  category: z.enum(['Men', 'Women', 'Co-ed', 'Family']),
  upiId: z.string().trim().regex(/^[\w.-]+@[\w.-]+$/, 'UPI ID looks like name@bank'),
  payeeName: z.string().trim().min(2, 'Enter the payee name'),
};
const layoutFields = {
  floors: z.coerce.number().int().min(1).max(30), roomsPerFloor: z.coerce.number().int().min(1).max(50),
  bedsPerRoom: z.coerce.number().int().min(1).max(12),
  rent: z.coerce.number().positive('Enter the rent per bed'), deposit: z.coerce.number().min(0),
};
const newProperty = z.object({ ...propertyFields, ...layoutFields });

// A property with its rooms and beds, inside the caller's transaction.
async function createProperty(t, organizationId, b, user) {
  const p = await t.property.create({ data: { organizationId, name: b.name, city: b.city, category: b.category, upiId: b.upiId, payeeName: b.payeeName } });
  const rooms = [];
  for (let f = 1; f <= b.floors; f++) for (let r = 1; r <= b.roomsPerFloor; r++) {
    rooms.push({ organizationId, propertyId: p.id, floor: f, number: `${f}${String(r).padStart(2, '0')}`, rent: b.rent, deposit: b.deposit });
  }
  await t.room.createMany({ data: rooms });
  const made = await t.room.findMany({ where: { propertyId: p.id }, select: { id: true } });
  await t.bed.createMany({ data: made.flatMap((room) => Array.from({ length: b.bedsPerRoom }, (_, i) => (
    { organizationId, roomId: room.id, label: String.fromCharCode(65 + i) }))) });
  await audit(t, user, 'property.created', b.name);
  return p;
}

module.exports = { propertyFields, newProperty, createProperty };
