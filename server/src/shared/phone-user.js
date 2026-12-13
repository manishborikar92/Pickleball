export const findOrCreatePhoneUser = async (db, { phone, ...fields }) => {
  const created = await db.user.createMany({ data: [{ phone, ...fields }], skipDuplicates: true });
  const user = await db.user.findUniqueOrThrow({ where: { phone } });
  return { user, isNewUser: created.count === 1 };
};
