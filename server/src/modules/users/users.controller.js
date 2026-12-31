import { ApiResponse } from '../../utils/api-response.js';
import { asyncHandler } from '../../utils/api-error.js';
import { DEFAULT_CUSTOMER_PERMISSIONS, Roles } from '../../shared/auth-constants.js';

const scopeProfile = (user, principal) => {
  if (principal.authMethod === 'customer_otp') {
    return { ...user, role: Roles.CUSTOMER, permissions: DEFAULT_CUSTOMER_PERMISSIONS, venue_roles: [] };
  }
  if (principal.authMethod === 'admin_password') {
    return { ...user, force_password_change: principal.forcePasswordChange };
  }
  return user;
};

export const createUsersController = ({ userService }) => ({
  currentUser: asyncHandler(async (req, res) => {
    const user = await userService.getCurrentUser(req.auth.subject);
    res.json(ApiResponse.success(scopeProfile(user, req.auth)));
  }),

  updateProfile: asyncHandler(async (req, res) => {
    const user = await userService.updateProfile({
      userId: req.auth.subject,
      name: req.validated.body.name,
    });

    res.json(ApiResponse.success(scopeProfile(user, req.auth), 'Profile updated'));
  }),

  myBookings: asyncHandler(async (req, res) => {
    const result = await userService.getMyBookings({
      userId: req.auth.subject,
      ...(req.validated.query.group && { group: req.validated.query.group }),
      status: req.validated.query.status,
      page: req.validated.query.page,
      limit: req.validated.query.limit,
    });
    res.json(ApiResponse.paginated(result.data, result.pagination));
  }),

  myOverview: asyncHandler(async (req, res) => {
    res.json(ApiResponse.success(await userService.getMyOverview({ userId: req.auth.subject })));
  }),

  myActiveHolds: asyncHandler(async (req, res) => {
    res.json(ApiResponse.success(await userService.getMyActiveHolds({ userId: req.auth.subject })));
  }),

  walletTransactions: asyncHandler(async (req, res) => {
    const result = await userService.getWalletTransactions({ ...req.validated.query, userId: req.auth.subject });
    res.json(ApiResponse.paginated(result.data, result.pagination));
  }),

  myWallet: asyncHandler(async (req, res) => {
    const result = await userService.getMyWallet({
      userId: req.auth.subject,
    });
    res.json(ApiResponse.success(result));
  }),

  completeOnboarding: asyncHandler(async (req, res) => {
    const result = await userService.completeOnboarding({
      userId: req.auth.subject,
      name: req.validated.body.name,
    });

    res.json(ApiResponse.success({ ...result, user: scopeProfile(result.user, req.auth) }, 'Onboarding completed'));
  }),
});
