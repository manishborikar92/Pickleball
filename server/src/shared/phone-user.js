export const lockPhoneNumbers = async (tx, ...phones) => {
  for (const phone of [...new Set(phones.filter(Boolean))].sort()) {
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${phone}, 191))`;
  }
};

export const findOrCreatePhoneUser = async (db, { phone, ...fields }) => {
  const created = await db.user.createMany({ data: [{ phone, ...fields }], skipDuplicates: true });
  const user = await db.user.findUniqueOrThrow({ where: { phone } });
  return { user, isNewUser: created.count === 1 };
};
