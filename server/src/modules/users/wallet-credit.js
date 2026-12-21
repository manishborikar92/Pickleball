import { ConflictError } from '../../utils/api-error.js';

// The caller must hold the user's wallet lock and commit this entry alongside
// the administrative operation that authorized it.
export async function issueAdministrativeWalletCredit(tx, { user, amount, bookingId, reason, venueId, actorId, requestKey }) {
  const balance = user.walletCredits.plus(amount);
  if (balance.greaterThan('99999999.99')) {
    throw new ConflictError('Credit would exceed the wallet balance limit', { code: 'WALLET_LIMIT_EXCEEDED' });
  }
  await tx.user.update({ where: { id: user.id }, data: { walletCredits: { increment: amount } } });
  return tx.walletTransaction.create({ data: {
    userId: user.id, bookingId, type: 'credit_issued', amount, balanceAfter: balance, reason,
    issuanceVenueId: venueId, issuedBy: actorId, requestKey,
  } });
}
