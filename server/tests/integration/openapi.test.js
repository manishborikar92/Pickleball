import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';

import createApp from '../../src/app.js';

test('OpenAPI JSON documents auth and onboarding endpoints', async () => {
  const app = createApp();

  const response = await request(app).get('/api/v1/docs/openapi.json');

  assert.equal(response.status, 200);
  assert.equal(response.body.openapi, '3.0.3');
  assert.ok(response.body.paths['/auth/otp/send']);
  assert.ok(response.body.paths['/auth/otp/verify']);
  const otpSend = response.body.paths['/auth/otp/send'].post;
  const otpVerify = response.body.paths['/auth/otp/verify'].post;
  assert.ok(otpSend.responses['429']);
  assert.ok(otpVerify.responses['429']);
  assert.ok(response.body.components.schemas.OtpSendResponse.required.includes('resend_after_seconds'));
  assert.equal(otpVerify.responses['200'].content['application/json'].schema.allOf[1].properties.data.$ref,
    '#/components/schemas/CustomerOtpResponse');
  const customerAuth = response.body.components.schemas.CustomerOtpResponse;
  assert.deepEqual(customerAuth.properties.next_step.enum, ['complete_onboarding', 'resume_booking']);
  assert.deepEqual(customerAuth.properties.user.properties.role.enum, ['customer']);
  assert.ok(response.body.paths['/auth/admin/login']);
  assert.ok(response.body.paths['/auth/refresh']);
  assert.ok(response.body.paths['/auth/onboarding']);
  assert.equal(
    response.body.paths['/auth/onboarding'].post.responses['200'].content['application/json'].schema.allOf[1].properties.data.$ref,
    '#/components/schemas/OnboardingResponse',
  );
  assert.ok(response.body.paths['/users/me']);
  assert.ok(response.body.paths['/users/me'].patch);
  assert.equal(response.body.paths['/users/me'].patch.requestBody.required, true);
  assert.ok(response.body.paths['/users/me'].patch.responses['400']);
  assert.ok(response.body.paths['/users/me'].patch.responses['403']);
  const history = response.body.paths['/users/me/bookings'].get;
  assert.deepEqual(history.parameters.map(({ name }) => name), ['group', 'status', 'page', 'limit']);
  assert.ok(history.responses['400'] && history.responses['401'] && history.responses['403']);
  const historyMeta = history.responses['200'].content['application/json'].schema.properties.meta;
  assert.deepEqual(historyMeta.required, ['pagination']);
  assert.equal(historyMeta.properties.pagination.$ref, '#/components/schemas/BookingHistoryPagination');
  const historyPagination = response.body.components.schemas.BookingHistoryPagination;
  assert.deepEqual(historyPagination.required, ['page', 'limit', 'total']);
  assert.deepEqual(Object.keys(historyPagination.properties), ['page', 'limit', 'total']);
  assert.equal(historyPagination.properties.page.maximum, Number.MAX_SAFE_INTEGER);
  assert.ok(response.body.paths['/users/me/wallet']);
  assert.ok(response.body.paths['/venues/{venueId}']);
  assert.ok(response.body.paths['/venues/slug/{slug}']);
  assert.ok(response.body.paths['/venues/{venueId}/availability']);
  const availability = response.body.components.schemas.VenueAvailability.properties;
  assert.equal(availability.venue_closed.type, 'boolean');
  const publicSchedule = availability.courts.items.properties.schedule;
  assert.deepEqual(publicSchedule.properties.status.enum, ['regular', 'modified_hours', 'closed', 'unavailable']);
  assert.deepEqual(Object.keys(publicSchedule.properties), ['status', 'effective_hours', 'unavailable_reason']);
  const courtPatch = response.body.paths['/admin/venues/{venueId}/courts/{courtId}'].patch;
  const courtInput = courtPatch.requestBody.content['application/json'].schema;
  assert.deepEqual(courtInput.properties.status.enum, ['active', 'offline']);
  assert.equal(courtInput.additionalProperties, false);
  assert.equal('reason' in courtInput.properties, false);
  const courtResponse = (operation) => operation.responses['200'].content['application/json'].schema.properties.data;
  const venuePaths = response.body.paths;
  const courtList = venuePaths['/admin/venues/{venueId}/courts'].get;
  const overview = venuePaths['/admin/venues/{venueId}/overview'].get;
  const rates = venuePaths['/admin/venues/{venueId}/base-rates'].get;
  for (const status of [
    courtResponse(courtPatch).properties.status,
    courtResponse(courtList).items.properties.status,
    courtResponse(overview).properties.courts.items.properties.status,
    courtResponse(rates).items.properties.court_status,
  ]) assert.deepEqual(status.enum, ['active', 'offline']);
  assert.deepEqual(courtPatch.requestBody.content['application/json'].schema.required, ['expected_updated_at']);
  assert.equal(courtPatch.requestBody.content['application/json'].schema.minProperties, 2);
  assert.ok(courtPatch.responses['409']);
  assert.equal(response.body.paths['/admin/venues/{venueId}/courts'].get.responses['200'].content['application/json'].schema.properties.data.type, 'array');
  const exceptions = response.body.paths['/admin/venues/{venueId}/exceptions'];
  const list = exceptions.get.responses['200'].content['application/json'].schema.properties;
  assert.equal(list.data.type, 'array');
  assert.ok(list.meta.properties.pagination.properties.hasNextPage);
  const saved = list.data.items.properties;
  assert.deepEqual(saved.exception_type.enum, ['closed', 'modified_hours', 'blocked']);
  assert.equal(saved.open_time.nullable, true);
  assert.equal(saved.close_time.nullable, true);
  assert.equal(saved.updated_at.format, 'date-time');
  const writtenException = exceptions.post.responses['201'].content['application/json'].schema.properties.data;
  const { courts_without_full_slot: courtsWithoutFullSlot, ...savedFields } = writtenException.properties;
  assert.deepEqual(savedFields, saved);
  assert.equal(courtsWithoutFullSlot.type, 'array');
  assert.ok(exceptions.post.responses['400']);
  assert.ok(response.body.paths['/bookings/price-preview']);
  assert.ok(response.body.paths['/bookings/hold']);
  assert.ok(response.body.paths['/bookings/{bookingId}/waiver']);
  assert.ok(response.body.paths['/bookings/{bookingId}/initiate-payment']);
  assert.ok(response.body.paths['/payments/{paymentId}']);
  assert.ok(response.body.paths['/reviews']);
  assert.ok(response.body.paths['/reviews'].post);
  assert.ok(response.body.paths['/reviews'].get);
  assert.ok(response.body.paths['/reviews/me']);
  assert.ok(response.body.paths['/reviews/moderation']);
  assert.ok(response.body.paths['/reviews/{reviewId}']);
  assert.ok(response.body.components.securitySchemes.bearerAuth);
  const adminWallet = response.body.paths['/admin/venues/{venueId}/users/{id}/wallet'].get.responses['200'].content['application/json'].schema;
  assert.equal(adminWallet.properties.data.type, 'array');
  assert.equal(adminWallet.properties.meta.properties.balance.type, 'number');
  const phoneChange = response.body.paths['/admin/venues/{venueId}/users/{id}/phone'].patch;
  assert.deepEqual(phoneChange.requestBody.content['application/json'].schema.required, ['phone', 'challenge_id', 'otp']);

  const authUser = response.body.components.schemas.AuthResponse.properties.user;
  assert.ok(authUser.required.includes('role'));
  assert.ok(authUser.required.includes('permissions'));
  assert.equal(authUser.properties.roles, undefined);

  const userProfile = response.body.components.schemas.UserProfile;
  assert.ok(userProfile.required.includes('role'));
  assert.ok(userProfile.required.includes('venue_roles'));
  assert.equal(userProfile.properties.roles, undefined);

  const onboardingResponse = response.body.components.schemas.OnboardingResponse;
  assert.equal(onboardingResponse.properties.user.$ref, '#/components/schemas/UserProfile');
});

test('Swagger UI route is available outside production', async () => {
  const app = createApp();

  const response = await request(app).get('/api/v1/docs/');

  assert.equal(response.status, 200);
  assert.match(response.text, /Swagger UI/);
});

test('OpenAPI JSON covers every built-in HTTP route', async () => {
  const app = createApp();

  const response = await request(app).get('/api/v1/docs/openapi.json');
  const documentedRoutes = new Set(
    Object.entries(response.body.paths).flatMap(([path, operations]) => (
      Object.keys(operations).map((method) => {
        const fullPath = path.startsWith('/api/v1') || path === '/' ? path : `/api/v1${path}`;
        return `${method.toUpperCase()} ${fullPath}`;
      })
    )),
  );

  [
    'GET /',
    'GET /api/v1/health',
    'GET /api/v1/live',
    'GET /api/v1/ready',
    'POST /api/v1/auth/otp/send',
    'POST /api/v1/auth/otp/verify',
    'POST /api/v1/auth/admin/login',
    'POST /api/v1/auth/admin/invitations',
    'POST /api/v1/auth/admin/activate',
    'POST /api/v1/auth/admin/forgot-password',
    'POST /api/v1/auth/admin/reset-password',
    'POST /api/v1/auth/admin/change-password',
    'POST /api/v1/auth/refresh',
    'POST /api/v1/auth/logout',
    'POST /api/v1/auth/logout-all',
    'POST /api/v1/auth/onboarding',
    'GET /api/v1/users/me',
    'PATCH /api/v1/users/me',
    'GET /api/v1/users/me/bookings',
    'GET /api/v1/users/me/wallet',
    'GET /api/v1/users/me/overview',
    'GET /api/v1/users/me/active-holds',
    'GET /api/v1/users/me/wallet/transactions',
    'GET /api/v1/admin/venues/{venueId}/accounts',
    'PATCH /api/v1/admin/venues/{venueId}/accounts/{id}',
    'POST /api/v1/admin/venues/{venueId}/accounts/{id}/suspend',
    'POST /api/v1/admin/venues/{venueId}/accounts/{id}/activate',
    'POST /api/v1/admin/venues/{venueId}/accounts/{id}/unlock',
    'POST /api/v1/admin/venues/{venueId}/accounts/{id}/force-password-reset',
    'DELETE /api/v1/admin/venues/{venueId}/accounts/{id}/invitation/link',
    'DELETE /api/v1/admin/venues/{venueId}/accounts/{id}/invitation',
    'GET /api/v1/admin/venues/{venueId}/users',
    'GET /api/v1/admin/venues/{venueId}/users/{id}/bookings',
    'GET /api/v1/admin/venues/{venueId}/users/{id}/wallet',
    'GET /api/v1/admin/venues/{venueId}/users/{id}/rewards',
    'POST /api/v1/admin/venues/{venueId}/users/{id}/credits',
    'POST /api/v1/admin/venues/{venueId}/users/{id}/phone-verification',
    'PATCH /api/v1/admin/venues/{venueId}/users/{id}/phone',
    'GET /api/v1/venues/{venueId}',
    'GET /api/v1/venues/slug/{slug}',
    'GET /api/v1/venues/{venueId}/availability',
    'GET /api/v1/admin/venues/{venueId}/courts',
    'GET /api/v1/admin/venues/{venueId}/overview',
    'POST /api/v1/admin/venues/{venueId}/bookings/{id}/cancel',
    'PATCH /api/v1/admin/venues/{venueId}/courts/{courtId}',
    'POST /api/v1/bookings/price-preview',
    'POST /api/v1/bookings/hold',
    'GET /api/v1/bookings/{bookingId}',
    'POST /api/v1/bookings/{bookingId}/waiver',
    'POST /api/v1/bookings/{bookingId}/initiate-payment',
    'GET /api/v1/payments/{paymentId}',
    'POST /api/v1/payments/{paymentId}/verify',
    'POST /api/v1/payments/webhooks/razorpay',
    'POST /api/v1/admin/venues/{venueId}/payments/{paymentId}/refunds',
    'GET /api/v1/admin/venues/{venueId}/payments/{paymentId}/refunds/{refundId}',
    'GET /api/v1/admin/venues/{venueId}/base-rates',
    'PUT /api/v1/admin/venues/{venueId}/base-rates/{courtId}',
    'GET /api/v1/admin/venues/{venueId}/pricing-preview',
    'GET /api/v1/admin/venues/{venueId}/coupons',
    'POST /api/v1/admin/venues/{venueId}/coupons',
    'PATCH /api/v1/admin/venues/{venueId}/coupons/{id}',
    'GET /api/v1/admin/venues/{venueId}/pricing-rules',
    'POST /api/v1/admin/venues/{venueId}/pricing-rules',
    'PATCH /api/v1/admin/venues/{venueId}/pricing-rules/{id}',
    'DELETE /api/v1/admin/venues/{venueId}/pricing-rules/{id}',
    'POST /api/v1/reviews',
    'GET /api/v1/reviews',
    'GET /api/v1/reviews/me',
    'GET /api/v1/reviews/moderation',
    'PATCH /api/v1/reviews/{reviewId}',
    'GET /api/v1/docs/openapi.json',
    'GET /api/v1/docs',
  ].forEach((route) => {
    assert.ok(documentedRoutes.has(route), `${route} missing from OpenAPI`);
  });
});
