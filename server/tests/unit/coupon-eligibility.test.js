import assert from 'node:assert/strict';
import test from 'node:test';
import { couponDefinitionSchema, couponEligibility } from '../../src/modules/venues/coupons.js';

const now = new Date('2026-12-17T10:00:00Z');
const coupon = { id: 'coupon', venueId: 'venue', discountType: 'percentage', discountValue: 50, isActive: true,
  maxUsesTotal: null, maxUsesPerPhone: 1, validFrom: now, validUntil: now };

test('eligibility preserves inclusive validity boundaries and uses canonical phone counts only when known', async () => {
  const calls = [];
  const db = { couponUsage: { count: async ({ where }) => { calls.push(where); return 1; } } };
  const check = (overrides, input) => couponEligibility(db, { coupon: { ...coupon, ...overrides }, venueId: 'venue', now, ...input });
  assert.equal(await check(), null);
  assert.deepEqual(calls, []);
  assert.equal(await check({}, { phone: '+919876543210' }), 'COUPON_LIMIT_REACHED');
  assert.deepEqual(calls.pop(), { couponId: coupon.id, phone: '+919876543210' });
  assert.equal(await check({ maxUsesTotal: 1 }), 'COUPON_LIMIT_REACHED');
  assert.deepEqual(calls.pop(), { couponId: coupon.id });
  assert.equal(await check({ venueId: null }, { venueId: 'other' }), null);
  assert.equal(await check({ venueId: 'other' }), 'COUPON_INVALID');
  assert.equal(await check({}, { now: new Date(now.getTime() + 1) }), 'COUPON_INVALID');
  assert.equal(await check({}, { now: new Date(now.getTime() - 1) }), 'COUPON_INVALID');
  assert.equal(await check({ discountValue: 101 }), 'COUPON_INVALID');
});

test('coupon entry supports open validity and rejects a sub-cent or non-increasing definition', () => {
  const input = { code: ' deal-1 ', discount_type: 'percentage', discount_value: 100, valid_from: now, valid_until: null };
  assert.equal(couponDefinitionSchema.validate(input).value.code, 'DEAL-1');
  assert.equal(couponDefinitionSchema.validate(input).error, undefined);
  assert.ok(couponDefinitionSchema.validate({ ...input, valid_until: now }).error);
  assert.ok(couponDefinitionSchema.validate({ ...input, discount_value: 0.000000001 }).error);
});
