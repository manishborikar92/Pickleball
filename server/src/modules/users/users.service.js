export const createUsersService = ({ repository }) => ({
  async getCurrentUser(userId) {
    return repository.getCurrentUser(userId);
  },

  async updateProfile({ userId, name }) {
    return repository.updateProfile({ userId, name });
  },

  async getMyBookings({ userId, group, status, page = 1, limit = 20 }) {
    return repository.getMyBookings({
      userId,
      ...(group && { group }),
      status,
      page,
      limit,
    });
  },

  getMyOverview: ({ userId }) => repository.getMyOverview({ userId }),
  getMyActiveHolds: ({ userId }) => repository.getMyActiveHolds({ userId }),
  getWalletTransactions: (query) => repository.getWalletTransactions(query),

  async getMyWallet({ userId }) {
    return repository.getMyWallet({ userId });
  },

  async completeOnboarding({ userId, name }) {
    const user = await repository.completeOnboarding({
      userId,
      name,
    });

    return {
      user,
      next_step: 'resume_booking',
    };
  },
});
