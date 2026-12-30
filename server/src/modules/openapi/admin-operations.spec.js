import { CourtStatus } from '@prisma/client';

const root = '/admin/venues/{venueId}';
const date = { type: 'string', format: 'date', example: '{{slotDate}}' };
const time = (example) => ({ type: 'string', pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$', example });
const uuid = (example) => ({ type: 'string', format: 'uuid', example });
const venue = { name: 'venueId', in: 'path', required: true, schema: uuid('{{venueId}}') };
const item = (variable) => ({ name: 'id', in: 'path', required: true, schema: uuid(`{{${variable}}}`) });
const pagination = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
  { name: 'from', in: 'query', schema: date },
  { name: 'to', in: 'query', schema: date },
  { name: 'court_id', in: 'query', schema: uuid('{{courtId}}') },
];
const exceptionListParameters = pagination.map((parameter) => ({
  ...parameter, example: parameter.schema.example ?? parameter.schema.default,
}));
const revision = key => ({ type: 'string', format: 'date-time', example: '{{' + key + 'UpdatedAt}}' });
const keyHeader = {
  name: 'Idempotency-Key', in: 'header', required: true, schema: uuid('{{idempotencyKey}}'),
  description: 'Reuse the UUID when retrying the identical submission. Generate a new UUID for a different submission.',
};
const bookingStatuses = ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled', 'walk_in'];
const selection = {
  court_ids: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: uuid(), example: ['{{courtId}}'] },
  slot_date: date,
  slot_start_times: { type: 'array', minItems: 1, maxItems: 12, uniqueItems: true, items: time(), example: ['11:00'] },
};
const walkInSelectionExample = { court_ids: ['{{courtId}}'], slot_date: '{{slotDate}}', slot_start_times: ['11:00'] };
const schedule = {
  day_of_week: { type: 'array', minItems: 1, maxItems: 7, uniqueItems: true, items: { type: 'integer', minimum: 0, maximum: 6 }, example: [0, 1, 2, 3, 4, 5, 6] },
  open_time: time('07:00'), close_time: time('23:59'),
  slot_duration_mins: { type: 'integer', enum: [30, 60, 90, 120], example: 60 },
  is_active: { type: 'boolean', example: true },
};
const exception = {
  exception_date: date, court_id: { ...uuid('{{courtId}}'), nullable: true },
  exception_type: { type: 'string', enum: ['closed', 'modified_hours', 'blocked'], example: 'modified_hours' },
  open_time: time('09:00'), close_time: time('18:00'),
  reason: { type: 'string', maxLength: 500, nullable: true, example: 'Adjusted hours' },
};
const walkIn = {
  ...selection,
  coupon_code: { type: 'string', minLength: 3, maxLength: 50, example: 'FIRST10' },
  player_name: { type: 'string', minLength: 2, maxLength: 100, example: 'Raj Kumar' },
  player_phone: { type: 'string', example: '+919876543210' },
  payment_method: { type: 'string', enum: ['cash'], example: 'cash' },
  amount_paid: { type: 'number', minimum: 0, maximum: 99999999.99, example: 500 },
  notes: { type: 'string', maxLength: 500, example: 'Front desk' },
};
const coupon = {
  code: { type: 'string', minLength: 3, maxLength: 50, pattern: '^[A-Za-z0-9_-]+$', example: 'FIRST10' },
  discount_type: { type: 'string', enum: ['flat', 'percentage'], example: 'percentage' },
  discount_value: { type: 'number', minimum: 0.01, maximum: 99999999.99, example: 10 },
  max_uses_total: { type: 'integer', nullable: true, minimum: 1, maximum: 2147483647, example: 100 },
  max_uses_per_phone: { type: 'integer', minimum: 1, maximum: 32767, default: 1, example: 1 },
  valid_from: { type: 'string', format: 'date-time', nullable: true, example: '2027-01-01T00:00:00Z' },
  valid_until: { type: 'string', format: 'date-time', nullable: true, example: '2027-06-01T00:00:00Z' },
  is_active: { type: 'boolean', default: true, example: true },
};
const modifier = {
  type: 'object', additionalProperties: false, required: ['type', 'adjustment_type', 'value'],
  properties: {
    type: { type: 'string', enum: ['time_modifier', 'court_modifier', 'flash_sale'] },
    days: { type: 'array', minItems: 1, maxItems: 7, uniqueItems: true, items: { type: 'string', enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] } },
    start_time: time('09:00'), end_time: { type: 'string', example: '10:00', description: 'Venue-local HH:mm or 24:00. Supply both times in increasing order.' },
    environment: { type: 'string', enum: ['indoor', 'outdoor'], description: 'Court modifiers only.' },
    adjustment_type: { type: 'string', enum: ['flat', 'percentage'] },
    value: { type: 'number', description: 'Signed, nonzero adjustment. Percentage reductions are limited to 100%.' },
  },
  example: { type: 'time_modifier', days: ['Saturday', 'Sunday'], start_time: '18:00', end_time: '22:00', adjustment_type: 'percentage', value: 20 },
};
const pricingRule = {
  name: { type: 'string', maxLength: 255, example: 'Weekend evenings' },
  court_id: { ...uuid('{{courtId}}'), nullable: true },
  rule: modifier,
  priority: { type: 'integer', minimum: -32768, maximum: 32767, default: 0, example: 10 },
  is_active: { type: 'boolean', default: true, example: true },
};
const editPricing = 'edit_pricing';
const couponErrors = 'Invalid input, COUPON_INVALID, or COUPON_LIMIT_REACHED';
const courtFields = {
  name: { type: 'string', minLength: 1, maxLength: 100, example: 'Championship Court' },
  surface_type: { type: 'string', nullable: true, minLength: 1, maxLength: 50, example: 'Pro Cushion' },
  status: { type: 'string', enum: Object.values(CourtStatus), example: 'active' },
};
const courtRevision = { type: 'string', format: 'date-time', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$', description: 'UTC ISO timestamp with millisecond precision from the court record.' };
const baseAmount = { type: 'number', minimum: 0.01, maximum: 99999999.99, multipleOf: 0.01, example: 500 };
const baseRate = {
  type: 'object', required: ['court_id', 'court_name', 'court_status', 'environment', 'rate_status', 'amount', 'updated_at'],
  properties: {
    court_id: uuid(), court_name: courtFields.name, court_status: courtFields.status,
    environment: { type: 'string', enum: ['indoor', 'outdoor'] },
    rate_status: { type: 'string', enum: ['valid', 'missing', 'invalid'] },
    amount: { type: 'number', nullable: true }, updated_at: { ...courtRevision, nullable: true },
  },
};
const adminCourt = {
  type: 'object', required: ['id', 'name', 'surface_type', 'status', 'environment', 'description', 'cover_image_url', 'display_order', 'updated_at'], properties: {
    id: uuid(), ...courtFields, environment: { type: 'string', enum: ['indoor', 'outdoor'] },
    description: { type: 'string', nullable: true }, cover_image_url: { type: 'string', nullable: true },
    display_order: { type: 'integer' }, updated_at: courtRevision,
  },
};
const courtResponse = (data) => ({
  type: 'object', required: ['success', 'message', 'data'], properties: { success: { type: 'boolean', example: true }, message: { type: 'string' }, data },
});
const object = (properties) => ({ type: 'object', required: Object.keys(properties), properties });
const array = (items) => ({ type: 'array', items });
const count = { type: 'integer', minimum: 0 };
const amount = { type: 'number' };
const instant = { type: 'string', format: 'date-time' };
const paginated = (items) => object({
  success: { type: 'boolean' }, message: { type: 'string' }, data: array(items),
  meta: object({ pagination: object({
    page: { type: 'integer', minimum: 1 }, limit: { type: 'integer', minimum: 1 },
    total: count, totalPages: count, hasNextPage: { type: 'boolean' }, hasPreviousPage: { type: 'boolean' },
  }) }),
});
const savedException = object({
  id: uuid(), updated_at: instant, ...exception,
  open_time: { ...exception.open_time, nullable: true },
  close_time: { ...exception.close_time, nullable: true },
});
const exceptionWriteResult = {
  ...savedException,
  properties: {
    ...savedException.properties,
    courts_without_full_slot: {
      ...array(object({ court_id: uuid(), slot_duration_mins: schedule.slot_duration_mins })),
      description: 'Included for a saved venue-wide hours override when some affected courts have no full slot.',
    },
  },
};
const bookingState = { type: 'string', enum: bookingStatuses };
const bookingType = { type: 'string', enum: ['online', 'walk_in'] };
const previewAdjustment = object({
  id: uuid(), name: pricingRule.name, priority: pricingRule.priority, type: modifier.properties.type,
  adjustment_type: modifier.properties.adjustment_type, value: modifier.properties.value,
});
const adminBooking = object({
  id: uuid(), booking_type: bookingType, status: bookingState, slot_date: date,
  session_start_time: time('09:00'), session_end_time: time('10:00'),
  session_start_at: instant, session_end_at: instant,
  player_name: { type: 'string', nullable: true }, notes: { type: 'string', nullable: true },
  total_amount: amount, currency: { type: 'string', example: 'INR' },
  courts: array(object({ id: uuid(), name: { type: 'string' } })),
  slots: array(object({ court_id: uuid(), start_time: time('09:00'), end_time: time('10:00'), status: bookingState })),
  payment: { ...object({ gateway: { type: 'string', enum: ['cash'] }, amount, currency: { type: 'string' }, status: { type: 'string' } }), nullable: true },
  cancellation_credit: { ...amount, nullable: true },
});
const overview = object({
  venue: object({ id: uuid(), name: { type: 'string' }, timezone: { type: 'string', example: 'Asia/Kolkata' }, currency: { type: 'string', example: 'INR' } }),
  date, as_of: instant,
  stats: object({
    revenue_today: amount, utilization: { type: 'number', minimum: 0, maximum: 100, nullable: true },
    pending_holds: count, active_courts: count, booking_count: count,
    capacity_court_minutes: count, reserved_court_minutes: count,
  }),
  courts: array(object({ id: uuid(), name: courtFields.name, surface_type: courtFields.surface_type,
    status: courtFields.status, environment: adminCourt.properties.environment, description: adminCourt.properties.description,
    cover_image_url: adminCourt.properties.cover_image_url, display_order: count })),
  court_grid: array(object({
    court_id: uuid(), court_name: { type: 'string' }, environment: adminCourt.properties.environment,
    slot_duration_mins: count, slots: array(object({
      start_time: time('09:00'), end_time: time('10:00'),
      status: { type: 'string', enum: ['available', 'past', 'pending', 'blocked', 'booked'] },
    })),
  })),
  bookings: array(adminBooking),
});

const responses = {
  400: 'Invalid input', 401: 'Authentication required', 403: 'Admin venue permission required',
  404: 'Resource unavailable at the specified venue', 409: 'Calendar, booking, quote, or idempotency conflict',
};

const operation = ({ summary, permission, parameters = [], properties, required, minProperties, statuses, detail, bodyExample, successSchema }) => ({
  tags: ['Admin Operations'],
  summary,
  description: `Requires an admin password session and the venue permission ${permission}.${detail ? ` ${detail}` : ''}`,
  security: [{ bearerAuth: [] }],
  parameters: [venue, ...parameters],
  ...(properties ? {
    requestBody: {
      required: true,
      content: { 'application/json': {
        ...(bodyExample ? { example: bodyExample } : {}),
        schema: {
          type: 'object', additionalProperties: false, properties,
          ...(required ? { required } : { minProperties: 1 }),
          ...(minProperties ? { minProperties } : {}),
        },
      } },
    },
  } : {}),
  responses: Object.fromEntries(Object.entries({ ...responses, ...statuses }).map(([status, description]) => [
    status, { description, ...(status === '204' ? {} : {
      content: { 'application/json': { schema: (Number(status) < 300 && successSchema) || {
        $ref: `#/components/schemas/${Number(status) < 400 ? 'ApiSuccess' : 'ApiError'}`,
      } } },
    }) },
  ])),
});

export const adminOperationsPaths = {
  [`${root}/overview`]: {
    get: operation({
      summary: 'Read the venue overview for today', permission: 'manage_bookings',
      statuses: { 200: 'Revenue, utilization, pending holds, court grid and activity', 409: 'INVALID_CALENDAR_CONFIGURATION' },
      successSchema: courtResponse(overview),
      detail: 'Uses the venue-local day. Revenue is the successful capture cohort net of processed refunds plus recorded cash. Utilization measures customer-reserved minutes against operating capacity; null indicates no capacity. Pending holds include unexpired holds for any session date.',
    }),
  },
  [`${root}/courts`]: {
    get: operation({
      summary: 'List administrative courts', permission: 'manage_courts', statuses: { 200: 'Court inventory with current revisions' },
      successSchema: courtResponse({ type: 'array', items: adminCourt }),
    }),
  },
  [`${root}/courts/{courtId}`]: {
    patch: operation({
      summary: 'Update court details or operational status', permission: 'manage_courts',
      parameters: [{ name: 'courtId', in: 'path', required: true, schema: uuid('{{courtId}}') }],
      properties: { ...courtFields, expected_updated_at: { ...courtRevision, example: '{{courtUpdatedAt}}' } },
      required: ['expected_updated_at'], minProperties: 2,
      bodyExample: { name: 'Championship Court', expected_updated_at: '{{courtUpdatedAt}}' },
      statuses: { 200: 'Updated court', 409: 'COURT_BOOKING_CONFLICT, COURT_UPDATE_CONFLICT or INVALID_PRICE_CONFIGURATION', 503: 'CALENDAR_BUSY' },
      successSchema: courtResponse(adminCourt),
      detail: 'Supply at least one editable field and the last observed updated_at. Offline prevents new reservations until explicit reactivation and conflicts with an ongoing or future booking or live hold. Use Date Exceptions for dated closures. Reactivation requires a valid base rate and respects the existing calendar.',
    }),
  },
  [`${root}/base-rates`]: {
    get: operation({
      summary: 'List court base rates', permission: editPricing, statuses: { 200: 'All non-deleted courts, including missing rates' },
      successSchema: courtResponse(array(baseRate)),
      detail: 'Amounts are rupees per slot. A missing rate has null amount and updated_at.',
    }),
  },
  [`${root}/base-rates/{courtId}`]: {
    put: operation({
      summary: 'Set a court base rate', permission: editPricing,
      parameters: [{ name: 'courtId', in: 'path', required: true, schema: uuid('{{courtId}}') }],
      properties: { amount: baseAmount, expected_updated_at: { ...revision('baseRate'), pattern: courtRevision.pattern, nullable: true } },
      required: ['amount', 'expected_updated_at'],
      bodyExample: { amount: 550, expected_updated_at: '{{baseRateUpdatedAt}}' },
      statuses: { 200: 'Updated rate', 201: 'Created missing rate', 409: 'STALE_ADMIN_EDIT', 503: 'CALENDAR_BUSY' },
      successSchema: courtResponse(baseRate),
      detail: 'Send the observed rate revision or null only for a missing rate. Successful changes are audited and apply to new quotes.',
    }),
  },
  [`${root}/pricing-preview`]: {
    get: operation({
      summary: 'Preview a court price', permission: editPricing,
      parameters: [
        { name: 'court_id', in: 'query', required: true, schema: uuid('{{courtId}}'), example: '{{courtId}}' },
        { name: 'slot_date', in: 'query', required: true, schema: date, example: '{{slotDate}}' },
        { name: 'slot_start_time', in: 'query', required: true, schema: time('10:00'), example: '10:00' },
      ],
      statuses: { 200: 'One slot before coupons', 409: 'INVALID_PRICE_CONFIGURATION or PRICE_OUT_OF_RANGE' },
      successSchema: courtResponse(object({
        court_id: uuid(), slot_date: date, slot_start_time: time('10:00'), timezone: { type: 'string' },
        base_rate: baseAmount, unit_price: amount, tax: amount, total: amount,
        adjustments: array({
          ...previewAdjustment,
          properties: {
            ...previewAdjustment.properties, start_time: modifier.properties.start_time, end_time: modifier.properties.end_time,
          },
        }),
      })),
      detail: 'Any valid venue-local date and start time. Applies active rules in order without checking availability or applying coupons.',
    }),
  },
  [`${root}/coupons`]: {
    get: operation({ summary: 'List venue coupons', permission: editPricing, parameters: pagination.slice(0, 2), statuses: { 200: 'Paginated active and inactive venue-owned coupons' } }),
    post: operation({ summary: 'Create a venue coupon', permission: editPricing, properties: coupon, required: ['code', 'discount_type', 'discount_value'],
      statuses: { 201: 'Created coupon', 409: 'DUPLICATE_COUPON' }, detail: 'Codes are normalized to uppercase and unique across venues. Percentage discounts are at most 100%.' }),
  },
  [`${root}/coupons/{id}`]: {
    patch: operation({ summary: 'Edit or change activation of a venue coupon', permission: editPricing, parameters: [item('couponId')], properties: { ...coupon, expected_updated_at: revision('coupon') },
      required: ['expected_updated_at'], minProperties: 2, bodyExample: { expected_updated_at: '{{couponUpdatedAt}}', is_active: false },
      statuses: { 200: 'Updated coupon', 409: 'DUPLICATE_COUPON or STALE_ADMIN_EDIT' } }),
  },
  [`${root}/pricing-rules`]: {
    get: operation({ summary: 'List venue pricing rules', permission: editPricing, parameters: pagination.slice(0, 2), statuses: { 200: 'Paginated active and inactive rules in descending priority order' } }),
    post: operation({ summary: 'Create a venue pricing rule', permission: editPricing, properties: pricingRule, required: ['name', 'rule'],
      statuses: { 201: 'Created pricing rule' }, detail: 'A time modifier requires weekdays or a time window. A timed discount (flash_sale) repeats during its time window on matching weekdays and requires a negative adjustment.' }),
  },
  [`${root}/pricing-rules/{id}`]: {
    patch: operation({ summary: 'Edit, reorder, or change activation of a pricing rule', permission: editPricing, parameters: [item('pricingRuleId')], properties: { ...pricingRule, expected_updated_at: revision('pricingRule') },
      required: ['expected_updated_at'], minProperties: 2, bodyExample: { expected_updated_at: '{{pricingRuleUpdatedAt}}', priority: 10 },
      statuses: { 200: 'Updated rule', 409: 'STALE_ADMIN_EDIT' }, detail: 'Higher priorities run first. A supplied rule replaces its JSON definition as a whole.' }),
    delete: operation({
      summary: 'Delete a pricing rule', permission: editPricing,
      parameters: [item('pricingRuleId'), {
        name: 'expected_updated_at', in: 'query', required: true, example: '{{pricingRuleUpdatedAt}}',
        schema: { ...revision('pricingRule'), pattern: courtRevision.pattern },
      }],
      statuses: { 204: 'Pricing rule deleted', 409: 'STALE_ADMIN_EDIT', 503: 'CALENDAR_BUSY' },
      detail: 'Permanently deletes an active or inactive rule using its observed revision. The audit records the previous definition. Existing bookings and holds retain their amounts.',
    }),
  },
  [`${root}/schedules`]: {
    get: operation({ summary: 'List operating hours', permission: 'edit_schedule', statuses: { 200: 'Venue calendar metadata and templates' } }),
    post: operation({
      summary: 'Create operating hours', permission: 'edit_schedule', properties: { court_id: uuid('{{courtId}}'), ...schedule },
      required: ['court_id', 'day_of_week', 'open_time', 'close_time', 'slot_duration_mins'], statuses: { 201: 'Created template' },
    }),
  },
  [`${root}/schedules/{id}`]: {
    patch: operation({ summary: 'Update operating hours', permission: 'edit_schedule', parameters: [item('scheduleId')], properties: { ...schedule, expected_updated_at: revision('schedule') },
      required: ['expected_updated_at'], minProperties: 2, bodyExample: { expected_updated_at: '{{scheduleUpdatedAt}}', close_time: '21:00' }, statuses: { 200: 'Updated template', 409: 'STALE_ADMIN_EDIT or SCHEDULE_OVERLAP or CALENDAR_BOOKING_CONFLICT' } }),
  },
  [`${root}/exceptions`]: {
    get: operation({
      summary: 'List daily exceptions', permission: 'edit_schedule', parameters: exceptionListParameters,
      statuses: { 200: 'Paginated exceptions' }, successSchema: paginated(savedException),
      detail: 'Dates are inclusive. court_id filters explicitly assigned exceptions. Omit it to include venue-wide and all court-specific exceptions.',
    }),
    post: operation({
      summary: 'Create a daily exception', permission: 'edit_schedule', properties: exception,
      required: ['exception_type', 'exception_date'], successSchema: courtResponse(exceptionWriteResult),
      bodyExample: { exception_date: '{{slotDate}}', court_id: null, exception_type: 'modified_hours', open_time: '09:00', close_time: '18:00' },
      statuses: { 201: 'Created exception', 400: 'Invalid input or INVALID_MODIFIED_HOURS', 409: 'EXCEPTION_OVERLAP or CALENDAR_BOOKING_CONFLICT', 503: 'CALENDAR_BUSY' },
      detail: 'Use today or a later venue-local date. Omit court_id or send null for all courts. Omit times for a full-day closure. Supply both times for modified hours and timed closures. A modified window must fit a full slot on at least one affected court.',
    }),
  },
  [`${root}/exceptions/{id}`]: {
    patch: operation({ summary: 'Update a daily exception', permission: 'edit_schedule', parameters: [item('exceptionId')], properties: { ...exception, expected_updated_at: revision('exception') },
      required: ['expected_updated_at'], minProperties: 2, bodyExample: { expected_updated_at: '{{exceptionUpdatedAt}}', reason: 'Holiday' },
      successSchema: courtResponse(exceptionWriteResult),
      statuses: { 200: 'Updated exception', 400: 'Invalid input or INVALID_MODIFIED_HOURS', 409: 'STALE_ADMIN_EDIT or EXCEPTION_OVERLAP or CALENDAR_BOOKING_CONFLICT', 503: 'CALENDAR_BUSY' } }),
    delete: operation({ summary: 'Delete a daily exception', permission: 'edit_schedule', parameters: [item('exceptionId'), { name: 'expected_updated_at', in: 'query', required: true, example: '{{exceptionUpdatedAt}}', schema: revision('exception') }], statuses: { 204: 'Exception deleted', 409: 'STALE_ADMIN_EDIT or CALENDAR_BOOKING_CONFLICT', 503: 'CALENDAR_BUSY' } }),
  },
  [`${root}/bookings`]: {
    get: operation({
      summary: 'List venue bookings', permission: 'manage_bookings',
      parameters: [...exceptionListParameters,
        { name: 'group', in: 'query', example: 'booked_sessions', schema: { type: 'string', enum: ['live_holds', 'booked_sessions'] } },
        { name: 'booking_type', in: 'query', example: 'online', schema: { type: 'string', enum: ['online', 'walk_in'] } },
        { name: 'status', example: 'confirmed', in: 'query', schema: { type: 'string', enum: bookingStatuses } }],
      statuses: { 200: 'Paginated bookings' },
      successSchema: paginated(adminBooking),
    }),
  },
  [`${root}/bookings/availability`]: {
    get: operation({
      summary: 'Read walk-in slots', permission: 'walk_in_entry',
      parameters: [
        { name: 'date', in: 'query', required: true, schema: date, example: '{{slotDate}}' },
        { name: 'kind', in: 'query', required: true, schema: { type: 'string', enum: ['walk_in'] }, example: 'walk_in' },
      ],
      statuses: { 200: 'Venue-local walk-in slots' },
      successSchema: courtResponse({ $ref: '#/components/schemas/VenueAvailability' }),
    }),
  },
  [`${root}/bookings/walk-in/price-preview`]: {
    post: operation({
      summary: 'Quote a walk-in', permission: 'walk_in_entry', properties: { ...selection, coupon_code: walkIn.coupon_code, player_phone: walkIn.player_phone },
      required: Object.keys(selection), statuses: { 200: 'Server quote and currency', 400: couponErrors },
      bodyExample: walkInSelectionExample, detail: 'To quote a coupon, add coupon_code and the player_phone for a per-phone eligibility check.',
    }),
  },
  [`${root}/bookings/walk-in`]: {
    post: operation({
      summary: 'Record a walk-in and cash payment', permission: 'walk_in_entry', parameters: [keyHeader], properties: walkIn,
      required: Object.keys(walkIn).filter((key) => !['notes', 'coupon_code'].includes(key)), statuses: { 200: 'Existing matching booking', 201: 'Recorded walk-in', 400: couponErrors },
      bodyExample: { ...walkInSelectionExample, player_name: 'Raj Kumar', player_phone: '+919876543210', payment_method: 'cash', amount_paid: 500 },
    }),
  },
  [`${root}/bookings/{id}/cancel`]: {
    post: operation({
      summary: 'Cancel an upcoming booking and issue wallet credit', permission: 'manage_bookings and issue_credits',
      parameters: [item('bookingId'), keyHeader],
      properties: { reason: { type: 'string', minLength: 1, maxLength: 500, example: 'Court maintenance' } },
      required: ['reason'],
      statuses: { 200: 'Cancelled booking or matching replay',
        409: 'INVALID_BOOKING_STATE, BOOKING_ALREADY_STARTED, CANCELLATION_SETTLEMENT_CONFLICT, WALLET_LIMIT_EXCEEDED or IDEMPOTENCY_KEY_REUSED',
        503: 'CALENDAR_BUSY' },
      successSchema: courtResponse(object({
        booking_id: uuid(), status: { type: 'string', enum: ['cancelled'] }, released_slot_count: count,
        credit_issued: { ...amount, minimum: 0 }, wallet_transaction_id: { ...uuid(), nullable: true },
        currency: { type: 'string', example: 'INR' }, replay: { type: 'boolean' },
      })),
      detail: 'Requires issue_credits at all customer-associated venues. Cancel confirmed online or walk-in bookings strictly before local session start. The server calculates the credit from settlement including redeemed wallet funds and deducting processed refunds. Scheduled booking messages are voided; automatic cancellation notices are deferred.',
    }),
  },
};
