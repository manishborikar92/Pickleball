import assert from 'node:assert/strict';
import test from 'node:test';
import { createOpenApiSpec } from '../../src/modules/openapi/openapi.spec.js';
import { buildConfig } from '../../src/config/env.js';

import {
  createPostmanCollection,
  createPostmanCollections,
} from '../../src/modules/openapi/postman.generator.js';

test('createPostmanCollection turns OpenAPI paths into request items', () => {
  const collection = createPostmanCollection({
    openapi: '3.0.3',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {
      '/api/v1/auth/otp/send': { post: { summary: 'Send OTP', tags: ['Auth'] } },
      '/api/v1/users/me': { get: { summary: 'Current user', tags: ['Users'] } },
    },
  });

  assert.equal(collection.info.name, 'Test API');
  assert.equal(collection.item.length, 2);
  assert.equal(collection.item[0].name, 'Auth');
  assert.equal(collection.item[0].item[0].request.method, 'POST');
  assert.equal(collection.item[0].item[0].request.url.raw, '{{baseUrl}}/api/v1/auth/otp/send');
});

test('createPostmanCollections generates separate collections for each tag', () => {
  const collections = createPostmanCollections({
    openapi: '3.0.3',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {
      '/api/v1/auth/otp/send': { post: { summary: 'Send OTP', tags: ['Auth'] } },
      '/api/v1/users/me': { get: { summary: 'Current user', tags: ['Users'] } },
    },
  });

  assert.equal(collections.length, 2);

  assert.equal(collections[0].info.name, 'Auth');
  assert.equal(collections[0].item.length, 1);
  assert.equal(collections[0].item[0].request.method, 'POST');
  assert.equal(collections[0].item[0].request.url.raw, '{{baseUrl}}/api/v1/auth/otp/send');

  assert.equal(collections[1].info.name, 'Users');
  assert.equal(collections[1].item.length, 1);
  assert.equal(collections[1].item[0].request.method, 'GET');
  assert.equal(collections[1].item[0].request.url.raw, '{{baseUrl}}/api/v1/users/me');
});

test('booking examples let callers opt into a coupon and show the required hold key', () => {
  const collections = createPostmanCollections(createOpenApiSpec({ config: buildConfig() }));
  const bookings = collections.find(({ info }) => info.name === 'Bookings');
  const preview = bookings.item.find(({ request }) => request.url.raw.endsWith('/price-preview')).request;
  const hold = bookings.item.find(({ request }) => request.url.raw.endsWith('/hold')).request;
  assert.equal(preview.auth, undefined);
  assert.equal(JSON.parse(preview.body.raw).coupon_code, undefined);
  assert.ok(hold.header.some(({ key, value }) => key === 'Idempotency-Key' && value === '{{idempotencyKey}}'));
  const admin = collections.find(({ info }) => info.name === 'Admin Operations');
  const walkIn = admin.item.find(({ request }) => request.url.raw.endsWith('/bookings/walk-in')).request;
  assert.equal(JSON.parse(walkIn.body.raw).coupon_code, undefined);
  const cancel = admin.item.find(({ request }) => request.url.raw.endsWith('/bookings/:id/cancel')).request;
  assert.ok(cancel.header.some(({ key, value }) => key === 'Idempotency-Key' && value === '{{idempotencyKey}}'));
  assert.deepEqual(Object.keys(JSON.parse(cancel.body.raw)), ['reason']);
  for (const path of ['/bookings/block', '/bookings/:id/release']) {
    assert.equal(admin.item.some(({ request }) => request.url.raw.endsWith(path)), false);
  }
  assert.equal(admin.item.find(({ request }) => request.url.raw.endsWith('/overview')).request.method, 'GET');
  const credit = admin.item.find(({ request }) => request.url.raw.endsWith('/users/:id/credits')).request;
  assert.ok(credit.header.some(({ key, value }) => key === 'Idempotency-Key' && value === '{{idempotencyKey}}'));
  assert.equal(JSON.parse(credit.body.raw).booking_id, undefined);
  const phone = admin.item.find(({ request }) => request.url.raw.endsWith('/users/:id/phone')).request;
  assert.equal(JSON.parse(phone.body.raw).phone, '{{replacementPhone}}');
});

test('generated customer OTP requests validate cooldown and customer session contracts', () => {
  const auth = createPostmanCollections(createOpenApiSpec()).find(({ info }) => info.name === 'Auth');
  const send = auth.item.find(({ request }) => request.url.raw.endsWith('/otp/send'));
  const verify = auth.item.find(({ request }) => request.url.raw.endsWith('/otp/verify'));
  assert.match(send.event[0].script.exec.join('\n'), /resend_after_seconds/);
  assert.match(verify.event[0].script.exec.join('\n'), /complete_onboarding.*resume_booking/);
  assert.match(verify.event[0].script.exec.join('\n'), /view_own_bookings/);
  assert.ok(verify.event[0].script.exec.some((line) => line.includes('set("accessToken"')));
});

test('generated availability request uses the local fixture date and checks the public schedule contract', () => {
  const collections = createPostmanCollections(createOpenApiSpec());
  const venues = collections.find(({ info }) => info.name === 'Venues');
  const availability = venues.item.find(({ request }) => request.url.raw.includes('/availability?'));
  assert.deepEqual(availability.request.url.query, [{ key: 'date', value: '{{slotDate}}' }]);
  assert.deepEqual(availability.request.url.variable, [{ key: 'venueId', value: '{{venueId}}' }]);
  assert.match(availability.event[0].script.exec.join('\n'), /effective_hours.*unavailable_reason/);
});

test('generated customer booking history request exposes opt-in pagination and status filters', () => {
  const users = createPostmanCollections(createOpenApiSpec()).find(({ info }) => info.name === 'Users');
  const history = users.item.find(({ request }) => request.url.raw.endsWith('/users/me/bookings')).request;
  const wallet = users.item.find(({ request }) => request.url.raw.endsWith('/wallet/transactions')).request;
  assert.deepEqual(wallet.url.query.map(({ key }) => key), ['page', 'limit', 'type']);
  const rewards = createPostmanCollections(createOpenApiSpec()).find(({ info }) => info.name === 'Rewards');
  const moderation = rewards.item.find(({ request }) => request.url.raw.endsWith('/reward-instances')).request;
  assert.ok(moderation.url.raw.endsWith('/admin/venues/:venueId/reward-instances'));
  assert.ok(moderation.url.query.some(({ key, disabled }) => key === 'search' && disabled));
  assert.deepEqual(history.url.query, [
    { key: 'group', value: 'past', disabled: true },
    { key: 'status', value: 'completed', disabled: true },
    { key: 'page', value: '2', disabled: true },
    { key: 'limit', value: '20', disabled: true },
  ]);
});

test('generated court administration requests use venue and court IDs and the observed revision', () => {
  const admin = createPostmanCollections(createOpenApiSpec()).find(({ info }) => info.name === 'Admin Operations');
  const rate = admin.item.find(({ request }) => request.url.raw.endsWith('/base-rates/:courtId')).request;
  assert.equal(rate.method, 'PUT');
  assert.equal(JSON.parse(rate.body.raw).expected_updated_at, '{{baseRateUpdatedAt}}');
  const remove = admin.item.find(({ request }) => request.method === 'DELETE' && request.url.raw.includes('/pricing-rules/')).request;
  assert.equal(remove.auth.type, 'bearer');
  assert.deepEqual(remove.url.variable, [{ key: 'venueId', value: '{{venueId}}' }, { key: 'id', value: '{{pricingRuleId}}' }]);
  assert.deepEqual(remove.url.query, [{ key: 'expected_updated_at', value: '{{pricingRuleUpdatedAt}}' }]);
  const preview = admin.item.find(({ request }) => request.url.raw.includes('/pricing-preview?')).request;
  assert.deepEqual(preview.url.query.map(({ key }) => key), ['court_id', 'slot_date', 'slot_start_time']);
  const list = admin.item.find(({ request }) => request.url.raw.endsWith('/courts')).request;
  const patch = admin.item.find(({ request }) => request.url.raw.endsWith('/courts/:courtId')).request;
  assert.equal(list.method, 'GET');
  assert.equal(patch.method, 'PATCH');
  assert.deepEqual(patch.url.variable, [{ key: 'venueId', value: '{{venueId}}' }, { key: 'courtId', value: '{{courtId}}' }]);
  assert.equal(JSON.parse(patch.body.raw).expected_updated_at, '{{courtUpdatedAt}}');
  assert.equal(patch.auth.type, 'bearer');
  const exceptions = admin.item.find(({ request }) => request.method === 'GET' && request.url.raw.endsWith('/exceptions')).request;
  assert.deepEqual(exceptions.url.query, [
    { key: 'page', value: '1', disabled: true }, { key: 'limit', value: '20', disabled: true },
    { key: 'from', value: '{{slotDate}}', disabled: true }, { key: 'to', value: '{{slotDate}}', disabled: true },
    { key: 'court_id', value: '{{courtId}}', disabled: true },
  ]);
});
