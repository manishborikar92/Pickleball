import assert from 'node:assert/strict';
import test from 'node:test';

import { createBookingPricingService } from '../../src/modules/bookings/booking-pricing.service.js';

const courtOne = {
  id: '22222222-2222-4222-8222-222222222221',
  name: 'Court 1',
  environment: 'outdoor',
  basePrice: { amount: 500 },
};

const courtTwo = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Court 2',
  environment: 'indoor',
  basePrice: { amount: 550 },
};

test('pricing preview calculates authoritative unit, tax, and total amounts', () => {
  const service = createBookingPricingService({ taxRate: 0.18 });

  const quote = service.buildQuote({
    courts: [courtOne, courtTwo],
    slotDate: '2026-06-20',
    slotStartTimes: ['09:00', '10:00'],
    slotDurationMins: 60,
    pricingRules: [
      {
        courtId: null,
        priority: 10,
        isActive: true,
        rule: {
          type: 'time_modifier',
          days: ['Saturday'],
          start_time: '09:00',
          end_time: '12:00',
          adjustment_type: 'percentage',
          value: 20,
        },
      },
      {
        courtId: courtTwo.id,
        priority: 5,
        isActive: true,
        rule: {
          type: 'court_modifier',
          environment: 'indoor',
          adjustment_type: 'percentage',
          value: 10,
        },
      },
    ],
  });

  assert.equal(quote.court_count, 2);
  assert.equal(quote.slot_count, 2);
  assert.equal(quote.slot_unit_count, 4);
  assert.equal(quote.session_start_time, '09:00');
  assert.equal(quote.session_end_time, '11:00');
  assert.equal(quote.session_duration_mins, 120);
  assert.deepEqual(quote.price_breakdown.units.map((unit) => unit.unit_price), [600, 600, 726, 726]);
  assert.equal(quote.price_breakdown.subtotal, 2652);
  assert.equal(quote.price_breakdown.tax, 477.36);
  assert.equal(quote.price_breakdown.total, 3129.36);
});

test('pricing applies valid coupons after unit pricing and before tax', () => {
  const service = createBookingPricingService({ taxRate: 0.18 });

  const quote = service.buildQuote({
    courts: [courtOne],
    slotDate: '2026-06-18',
    slotStartTimes: ['09:00', '10:00'],
    slotDurationMins: 60,
    pricingRules: [],
    coupon: {
      code: 'FIRST10',
      discountType: 'percentage',
      discountValue: 10,
    },
  });

  assert.equal(quote.price_breakdown.subtotal, 1000);
  assert.equal(quote.price_breakdown.coupon_discount, 100);
  assert.equal(quote.price_breakdown.tax, 162);
  assert.equal(quote.price_breakdown.total, 1062);
});

test('createBookingPricingService requires taxRate configuration', () => {
  assert.throws(() => {
    createBookingPricingService();
  }, /taxRate is required/);

  assert.throws(() => {
    createBookingPricingService({});
  }, /taxRate is required/);
});

test('pricing calculates 0 tax when taxRate is 0', () => {
  const service = createBookingPricingService({ taxRate: 0 });

  const quote = service.buildQuote({
    courts: [courtOne],
    slotDate: '2026-06-18',
    slotStartTimes: ['09:00'],
    slotDurationMins: 60,
    pricingRules: [],
  });

  assert.equal(quote.price_breakdown.subtotal, 500);
  assert.equal(quote.price_breakdown.tax, 0);
  assert.equal(quote.price_breakdown.total, 500);
});

test('configured base rates must be positive and precise, while admin blocks cost zero', () => {
  const service = createBookingPricingService({ taxRate: 0 });
  const selection = { slotDate: '2026-06-18', slotStartTime: '09:00' };
  for (const amount of [0, -1, 0.001, 100000000, NaN, Infinity, null, 'bad']) {
    assert.throws(() => service.calculateUnitPrice({ ...selection, court: { ...courtOne, basePrice: { amount } } }),
      (error) => error.details.code === 'INVALID_PRICE_CONFIGURATION');
  }
  const block = service.buildQuote({ kind: 'admin_block', courts: [{ ...courtOne, basePrice: null }],
    slotDate: selection.slotDate, slotStartTimes: [selection.slotStartTime] });
  assert.equal(block.price_breakdown.total, 0);
  assert.throws(() => service.calculateUnitPrice({ ...selection, court: { id: courtOne.id, price: 500 } }),
    (error) => error.details.code === 'INVALID_PRICE_CONFIGURATION');
});

test('the preview reports ordered matching adjustments and the same tax as a one-slot quote', () => {
  const service = createBookingPricingService({ taxRate: 0.18 });
  const pricingRules = [
    { id: 'discount', priority: 1, rule: { type: 'flash_sale', start_time: '09:00', end_time: '10:00',
      days: ['Thursday'], adjustment_type: 'percentage', value: -10 } },
    { id: 'flat', priority: 2, rule: { type: 'court_modifier', environment: 'outdoor', adjustment_type: 'flat', value: 50 } },
    { id: 'other', priority: 3, courtId: courtTwo.id, rule: { type: 'court_modifier', adjustment_type: 'flat', value: 100 } },
    { id: 'inactive', isActive: false, rule: { type: 'court_modifier', adjustment_type: 'flat', value: 200 } },
  ];
  const selection = { court: { ...courtOne, environment: 'outdoor' }, slotStartTime: '09:00', pricingRules };
  for (const slotDate of ['2026-06-18', '2026-06-25']) {
    const preview = service.previewUnit({ ...selection, slotDate });
    assert.deepEqual(preview.adjustments.map(({ id }) => id), ['flat', 'discount']);
    assert.equal(preview.unit_price, 495);
    const quote = service.buildQuote({ courts: [selection.court], slotDate, slotStartTimes: ['09:00'], pricingRules });
    assert.equal(preview.tax, quote.price_breakdown.tax);
    assert.equal(preview.total, quote.price_breakdown.total);
  }
  assert.equal(service.previewUnit({ ...selection, slotDate: '2026-06-18', slotStartTime: '10:00' }).unit_price, 550);
  assert.equal(service.previewUnit({ ...selection, slotDate: '2026-06-19' }).unit_price, 550);
  pricingRules[0].rule.value = -100;
  assert.equal(service.previewUnit({ ...selection, slotDate: '2026-06-18' }).unit_price, 0);
});

test('supported duration grids preserve per-court money and the shared session duration', () => {
  const service = createBookingPricingService({ taxRate: 0 });
  for (const [duration, end] of [[30, '09:30'], [60, '10:00'], [90, '10:30'], [120, '11:00']]) {
    const quote = service.buildQuote({ courts: [courtOne, courtTwo], slotDate: '2026-06-18', slotStartTimes: ['09:00'], slotDurationMins: duration });
    assert.equal(quote.session_duration_mins, duration);
    assert.equal(quote.session_end_time, end);
    assert.equal(quote.slot_unit_count, 2);
    assert.deepEqual(quote.price_breakdown.units.map(({ unit_price }) => unit_price), [500, 550]);
    assert.equal(quote.price_breakdown.total, 1050);
  }
  const quote = service.buildQuote({ courts: [courtOne, courtTwo], slotDate: '2026-06-18', slotStartTimes: ['09:00', '09:30'], slotDurationMins: 30 });
  assert.equal(quote.session_duration_mins, 60);
  assert.equal(quote.slot_unit_count, 4);
  assert.equal(quote.price_breakdown.total, 2100);
});

