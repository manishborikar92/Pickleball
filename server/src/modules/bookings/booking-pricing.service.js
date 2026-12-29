import {
  addMinutesToTime,
  getDayName,
  roundMoney,
  timeToMinutes,
} from './booking-time.js';
import { MAX_PRICE, requireBaseRate } from '../venues/base-prices.js';
import { ConflictError } from '../../utils/api-error.js';

const getAmount = (value) => {
  const text = value?.toString().trim();
  const amount = text ? Number(text) : NaN;
  if (!Number.isFinite(amount) || amount < 0) {
    throw new ConflictError('The price configuration is missing or invalid', { code: 'INVALID_PRICE_CONFIGURATION' });
  }
  return amount;
};

const matchesTimeWindow = (rule, slotStartTime) => {
  const start = rule.start_time;
  const end = rule.end_time;
  if (!start || !end) return true;
  const slotMinutes = timeToMinutes(slotStartTime);
  return slotMinutes >= timeToMinutes(start) && slotMinutes < timeToMinutes(end);
};

const matchesRule = ({ rule, court, slotDate, slotStartTime }) => {
  if (!rule?.type) return false;

  if (!matchesTimeWindow(rule, slotStartTime)) {
    return false;
  }

  if (Array.isArray(rule.days) && rule.days.length > 0) {
    const day = getDayName(slotDate);
    if (!rule.days.includes(day)) {
      return false;
    }
  }

  if (rule.type === 'court_modifier') {
    return !rule.environment || rule.environment === court.environment;
  }

  return ['time_modifier', 'flash_sale'].includes(rule.type);
};

const applyAdjustment = (amount, rule) => {
  const value = Number(rule.value || 0);
  if (rule.adjustment_type === 'percentage') {
    return amount + (amount * value / 100);
  }
  return amount + value;
};

const normalizeCoupon = (coupon) => {
  if (!coupon) return null;
  if (!['flat', 'percentage'].includes(coupon.discountType)) {
    throw new ConflictError('The coupon configuration is invalid', { code: 'COUPON_INVALID' });
  }
  return {
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: getAmount(coupon.discountValue),
  };
};

export const createBookingPricingService = ({ taxRate } = {}) => {
  if (taxRate === undefined) {
    throw new Error('taxRate is required to initialize BookingPricingService');
  }

  const calculateUnitPrice = ({ court, slotDate, slotStartTime, pricingRules = [] }, adjustments) => {
    let amount = requireBaseRate(court);
    const activeRules = pricingRules
      .filter((rule) => rule?.isActive !== false && (!rule.courtId || rule.courtId === court.id))
      .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0));

    for (const { id, name, priority, rule } of activeRules) {
      if (!matchesRule({ rule, court, slotDate, slotStartTime })) continue;
      amount = applyAdjustment(amount, rule);
      adjustments?.push({
        id, name, priority, type: rule.type, adjustment_type: rule.adjustment_type, value: rule.value,
        ...(rule.start_time && { start_time: rule.start_time, end_time: rule.end_time }),
      });
    }
    return roundMoney(Math.max(0, amount));
  };

  const totals = (subtotal, coupon) => {
    const normalizedCoupon = normalizeCoupon(coupon);
    let couponDiscount = 0;
    if (normalizedCoupon?.discountType === 'flat') {
      couponDiscount = Math.min(normalizedCoupon.discountValue, subtotal);
    } else if (normalizedCoupon?.discountType === 'percentage') {
      couponDiscount = subtotal * normalizedCoupon.discountValue / 100;
    }

    const taxable = Math.max(0, subtotal - couponDiscount);
    const tax = roundMoney(taxable * taxRate);
    const total = roundMoney(taxable + tax);
    if (![subtotal, tax, total].every((amount) => Number.isFinite(amount) && amount >= 0 && amount <= MAX_PRICE)) {
      throw new ConflictError('The selection price is outside the supported range', { code: 'PRICE_OUT_OF_RANGE' });
    }
    return { subtotal, coupon_discount: roundMoney(couponDiscount), tax, total };
  };

  return {
    calculateUnitPrice,

    previewUnit(selection) {
      const adjustments = [];
      const unit_price = calculateUnitPrice(selection, adjustments);
      const { tax, total } = totals(unit_price);
      return { base_rate: Number(selection.court.basePrice.amount), adjustments, unit_price, tax, total };
    },

    buildQuote({
      courts = [],
      slotDate,
      slotStartTimes = [],
      slotDurationMins = 60,
      pricingRules = [],
      coupon = null,
      kind = 'customer',
    }) {
      const units = courts.flatMap((court) => slotStartTimes.map((slotStartTime) => {
        const unitPrice = kind === 'admin_block' ? 0 : calculateUnitPrice({
          court,
          slotDate,
          slotStartTime,
          pricingRules,
        });

        return {
          court_id: court.id,
          court_name: court.name,
          slot_start_time: slotStartTime,
          slot_end_time: addMinutesToTime(slotStartTime, slotDurationMins),
          unit_price: unitPrice,
        };
      }));

      const subtotal = roundMoney(units.reduce((sum, unit) => sum + unit.unit_price, 0));
      const sessionStart = slotStartTimes[0];
      const sessionEnd = addMinutesToTime(slotStartTimes[slotStartTimes.length - 1], slotDurationMins);

      return {
        court_count: courts.length,
        slot_count: slotStartTimes.length,
        slot_unit_count: units.length,
        session_start_time: sessionStart,
        session_end_time: sessionEnd,
        session_duration_mins: slotStartTimes.length * slotDurationMins,
        price_breakdown: { units, ...totals(subtotal, coupon) },
      };
    }
  };
};
