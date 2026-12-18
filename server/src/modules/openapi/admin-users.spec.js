const root = '/admin/venues/{venueId}';
const uuid = (example) => ({ type: 'string', format: 'uuid', example });
const role = { type: 'string', enum: ['staff', 'manager', 'super_admin'], example: 'manager' };
const venue = { name: 'venueId', in: 'path', required: true, schema: uuid('{{venueId}}') };
const item = (variable) => ({ name: 'id', in: 'path', required: true, schema: uuid(`{{${variable}}}`) });
const phone = { type: 'string', example: '{{customerPhone}}' };
const replacementPhone = { type: 'string', example: '{{replacementPhone}}' };
const text = { type: 'string' };
const dateTime = { type: 'string', format: 'date-time' };
const nullableDateTime = { ...dateTime, nullable: true };
const number = { type: 'number' };
const object = (properties) => ({ type: 'object', properties });
const array = (items) => ({ type: 'array', items });
const pageInfo = object({ page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' }, hasNextPage: { type: 'boolean' }, hasPreviousPage: { type: 'boolean' } });
const success = (data, meta) => ({ type: 'object', required: ['success', 'message', 'data'], properties: { success: { type: 'boolean', example: true }, message: text, data, ...(meta ? { meta } : {}) } });
const paginated = (items, extra = {}) => success(array(items), object({ pagination: pageInfo, ...extra }));
const accountRecord = object({ id: uuid(), name: text, email: { type: 'string', format: 'email' }, role, status: { type: 'string', enum: ['invited', 'invitation_expired', 'invitation_revoked', 'withdrawn', 'active', 'locked', 'suspended'] }, locked_until: nullableDateTime, force_password_change: { type: 'boolean' }, created_at: dateTime, last_login_at: nullableDateTime, invitation: { ...object({ expires_at: dateTime, delivery: { ...text, nullable: true } }), nullable: true } });
const profile = object({ id: uuid(), name: { ...text, nullable: true }, phone: text, phone_verified: { type: 'boolean' } });
const walletEntry = object({ id: uuid(), type: { type: 'string', enum: ['credit_issued', 'credit_redeemed'] }, amount: number, balance_after: number, reason: { ...text, nullable: true }, booking_id: { ...uuid(), nullable: true }, venue_id: { ...uuid(), nullable: true }, created_at: dateTime });
const booking = object({ id: uuid(), court_names: array(text), venue: object({ id: uuid(), name: text, slug: text }), slot_date: { type: 'string', format: 'date' }, slot_start_time: text, slot_end_time: text, status: text, total_amount: number, has_review: { type: 'boolean' } });
const reward = object({ id: uuid(), mechanism_type: text, mechanism_name: text, status: text, booking_id: uuid(), booking_slot_date: { type: 'string', format: 'date-time' }, expires_at: dateTime, created_at: dateTime, outcome: object({ prize_id: text, label: text, type: text, terms: text }), voucher: object({ code: text, valid_until: dateTime, redeemed: { type: 'boolean' }, redeemed_at: dateTime }), redemption_note: text });
const pagination = [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } }];
const errors = { 400: 'Invalid inputs', 401: 'Authentication required', 403: 'Missing venue permission or protected identity', 404: 'Resource unavailable in venue scope', 409: 'Conflict, duplicate identifier, invalid state or idempotency key reuse', 429: 'Rate limited', 503: 'Required delivery infrastructure unavailable' };
function operation(summary, permission, { id, parameters = [], properties, required, results = { 200: 'Success' }, detail = '', example, responseSchema = success({ type: 'object' }) } = {}) {
  return {
    tags: ['Admin Operations'], summary,
    description: `Requires an unrestricted admin-password session and ${permission} at this venue. ${detail}`,
    security: [{ bearerAuth: [] }],
    parameters: [venue, ...(id ? [item(id)] : []), ...parameters],
    ...(properties ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, properties, ...(required ? { required } : { minProperties: 1 }) }, ...(example ? { example } : {}) } } } } : {}),
    responses: Object.fromEntries(Object.entries({ ...errors, ...results }).map(([status, description]) => [status, { description, ...(status === '204' ? {} : { content: { 'application/json': { schema: Number(status) < 400 ? responseSchema : { $ref: '#/components/schemas/ApiError' } } } }) }])),
  };
}
const account = (summary, options = {}) => operation(summary, 'manage_courts', { id: 'adminAccountId', responseSchema: success(accountRecord), ...options });
const user = (summary, permission, options = {}) => operation(summary, permission, { id: 'customerId', ...options });
export const adminUsersPaths = {
  [`${root}/accounts`]: { get: operation('List venue administrator accounts', 'manage_courts', { parameters: [...pagination, { name: 'role', in: 'query', schema: role }, { name: 'status', in: 'query', schema: accountRecord.properties.status }], responseSchema: paginated(accountRecord), detail: 'Returns user ID, name, email, venue role, effective status, lockout expiry, forced-change flag and invitation metadata.' }) },
  [`${root}/accounts/{id}`]: { patch: account('Edit administrator account', { properties: { name: { type: 'string', minLength: 2, maxLength: 255, example: 'Venue Manager' }, email: { type: 'string', format: 'email', example: '{{adminEmail}}' }, role }, detail: 'Global identity changes require authority across affected venues; privileged role changes require Super Admin authority.' }) },
  [`${root}/accounts/{id}/suspend`]: { post: account('Suspend administrator', { properties: { reason: { type: 'string', maxLength: 500, example: 'Account administration' } }, required: ['reason'], detail: 'Revokes admin-password sessions and lifecycle links.' }) },
  [`${root}/accounts/{id}/activate`]: { post: account('Reactivate administrator') },
  [`${root}/accounts/{id}/unlock`]: { post: account('Unlock administrator') },
  [`${root}/accounts/{id}/force-password-reset`]: { post: account('Require administrator password reset', { results: { 200: 'Existing valid reset', 202: 'Reset email queued' }, detail: 'Revokes password sessions and queues a reset link atomically.' }) },
  [`${root}/accounts/{id}/invitation/link`]: { delete: account('Revoke invitation link', { results: { 204: 'Link revoked; invitation retained' } }) },
  [`${root}/accounts/{id}/invitation`]: { delete: account('Withdraw pending invitation', { results: { 204: 'Invitation withdrawn' } }) },
  [`${root}/users`]: { get: operation('Look up customer by phone', 'manage_bookings', { parameters: [{ name: 'phone', in: 'query', required: true, example: '{{customerPhone}}', schema: phone }], responseSchema: success(array(profile)), detail: 'Exact normalized phone match; customer must have non-block booking history at the venue.' }) },
  [`${root}/users/{id}/bookings`]: { get: user('List customer booking history', 'manage_bookings', { parameters: [...pagination, { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled', 'walk_in'] } }], responseSchema: paginated(booking) }) },
  [`${root}/users/{id}/wallet`]: { get: user('List customer global wallet ledger', 'issue_credits', { parameters: pagination, responseSchema: paginated(walletEntry, { balance: number, currency: { type: 'string', example: 'INR' } }), detail: 'Requires authority at all associated venues. The paginated envelope contains meta.balance and meta.currency.' }) },
  [`${root}/users/{id}/rewards`]: { get: user('List customer reward instances', 'manage_bookings', { parameters: pagination, responseSchema: paginated(reward) }) },
  [`${root}/users/{id}/credits`]: { post: user('Issue customer wallet credits', 'issue_credits', { parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: uuid('{{idempotencyKey}}') }], properties: { amount: { type: 'number', minimum: 0.01, maximum: 99999999.99, multipleOf: 0.01, example: 250 }, reason: { type: 'string', maxLength: 500, example: 'Service adjustment' }, booking_id: uuid('{{bookingId}}') }, required: ['amount', 'reason'], example: { amount: 250, reason: 'Service adjustment' }, responseSchema: success(walletEntry), results: { 200: 'Equivalent replay', 201: 'Credit committed' }, detail: 'Positive INR credit, transactional ledger, audit and notification. Requires authority at all associated venues.' }) },
  [`${root}/users/{id}/phone-verification`]: { post: user('Send replacement phone verification code', 'manage_courts', { properties: { phone: replacementPhone }, required: ['phone'], responseSchema: success(object({ challenge_id: uuid(), expires_at: dateTime })), results: { 202: 'Challenge created and code dispatched' }, detail: 'Returns challenge_id and expires_at; code is sent to the replacement phone.' }) },
  [`${root}/users/{id}/phone`]: { patch: user('Verify and update customer phone', 'manage_courts', { properties: { phone: replacementPhone, challenge_id: uuid('{{phoneChallengeId}}'), otp: { type: 'string', pattern: '^\\d{6}$', example: '{{phoneVerificationCode}}' } }, required: ['phone', 'challenge_id', 'otp'], responseSchema: success(profile), detail: 'Requires authority at all associated venues and a valid, actor-bound replacement phone challenge.' }) },
};
