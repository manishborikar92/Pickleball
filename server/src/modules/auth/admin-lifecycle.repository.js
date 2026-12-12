import { randomUUID } from 'node:crypto';

export const revokeLifecycleTokens = async (tx, { credentialId, purpose, now }) => {
  const scope = { credentialId, ...(purpose ? { purpose } : {}) };
  await tx.adminLifecycleToken.updateMany({
    where: { ...scope, consumedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.adminAuthEmail.updateMany({
    where: {
      status: 'pending',
      token: { ...scope, OR: [{ consumedAt: { not: null } }, { revokedAt: { not: null } }] },
    },
    data: { status: 'cancelled', payload: null, leaseId: null, leaseUntil: null },
  });
};

export const claimAdminEmail = async (db, now) => {
  const leaseId = randomUUID();
  const leaseUntil = new Date(now.getTime() + 45000);
  const [job] = await db.$queryRaw`
    WITH due AS (
      SELECT id FROM admin_auth_emails
      WHERE status = 'pending' AND next_attempt_at <= ${now}
        AND (lease_until IS NULL OR lease_until <= ${now})
      ORDER BY next_attempt_at, id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE admin_auth_emails AS job
      SET lease_id = ${leaseId}::uuid, lease_until = ${leaseUntil}, attempts = attempts + 1
    FROM due WHERE job.id = due.id
    RETURNING job.id, job.payload, job.attempts, job.token_id AS "tokenId",
      job.created_at AS "createdAt", job.lease_id AS "leaseId"
  `;
  return job;
};

export const updateClaimedEmail = (db, job, data) => db.adminAuthEmail.updateMany({
  where: { id: job.id, leaseId: job.leaseId, status: 'pending' }, data,
});

export const finishAdminEmail = (db, job, status) => updateClaimedEmail(db, job, {
  status, payload: null, leaseId: null, leaseUntil: null,
});
