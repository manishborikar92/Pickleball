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
const keyHeader = {
  name: 'Idempotency-Key', in: 'header', required: true, schema: uuid('{{idempotencyKey}}'),
  description: 'Reuse the UUID when retrying the identical submission. Generate a new UUID for a different submission.',
};
const bookingStatuses = ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled', 'walk_in', 'admin_block'];
const selection = {
  court_ids: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: uuid(), example: ['{{courtId}}'] },
  slot_date: date,
  slot_start_times: { type: 'array', minItems: 1, maxItems: 12, uniqueItems: true, items: time(), example: ['11:00'] },
};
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
  player_name: { type: 'string', minLength: 2, maxLength: 100, example: 'Raj Kumar' },
  player_phone: { type: 'string', example: '+919876543210' },
  payment_method: { type: 'string', enum: ['cash'], example: 'cash' },
  amount_paid: { type: 'number', minimum: 0, maximum: 99999999.99, example: 500 },
  notes: { type: 'string', maxLength: 500, example: 'Front desk' },
};

const responses = {
  400: 'Invalid input', 401: 'Authentication required', 403: 'Admin venue permission required',
  404: 'Resource unavailable at the specified venue', 409: 'Calendar, booking, quote, or idempotency conflict',
};

const operation = ({ summary, permission, parameters = [], properties, required, statuses, detail }) => ({
  tags: ['Admin Operations'],
  summary,
  description: `Requires an admin password session and the venue permission ${permission}.${detail ? ` ${detail}` : ''}`,
  security: [{ bearerAuth: [] }],
  parameters: [venue, ...parameters],
  ...(properties ? {
    requestBody: {
      required: true,
      content: { 'application/json': { schema: {
        type: 'object', additionalProperties: false, properties,
        ...(required ? { required } : { minProperties: 1 }),
      } } },
    },
  } : {}),
  responses: Object.fromEntries(Object.entries({ ...responses, ...statuses }).map(([status, description]) => [
    status, { description, ...(status === '204' ? {} : {
      content: { 'application/json': { schema: {
        $ref: `#/components/schemas/${Number(status) < 400 ? 'ApiSuccess' : 'ApiError'}`,
      } } },
    }) },
  ])),
});

export const adminOperationsPaths = {
  [`${root}/schedules`]: {
    get: operation({ summary: 'List operating hours', permission: 'edit_schedule', statuses: { 200: 'Venue calendar metadata and templates' } }),
    post: operation({
      summary: 'Create operating hours', permission: 'edit_schedule', properties: { court_id: uuid('{{courtId}}'), ...schedule },
      required: ['court_id', 'day_of_week', 'open_time', 'close_time', 'slot_duration_mins'], statuses: { 201: 'Created template' },
    }),
  },
  [`${root}/schedules/{id}`]: {
    patch: operation({ summary: 'Update operating hours', permission: 'edit_schedule', parameters: [item('scheduleId')], properties: schedule, statuses: { 200: 'Updated template' } }),
  },
  [`${root}/exceptions`]: {
    get: operation({ summary: 'List daily exceptions', permission: 'edit_schedule', parameters: pagination, statuses: { 200: 'Paginated exceptions' } }),
    post: operation({
      summary: 'Create a daily exception', permission: 'edit_schedule', properties: exception,
      required: ['exception_type', 'exception_date'], statuses: { 201: 'Created exception' },
      detail: 'Omit times for a closure. Supply both times for modified hours and timed blocks.',
    }),
  },
  [`${root}/exceptions/{id}`]: {
    patch: operation({ summary: 'Update a daily exception', permission: 'edit_schedule', parameters: [item('exceptionId')], properties: exception, statuses: { 200: 'Updated exception' } }),
    delete: operation({ summary: 'Delete a daily exception', permission: 'edit_schedule', parameters: [item('exceptionId')], statuses: { 204: 'Exception deleted' } }),
  },
  [`${root}/bookings`]: {
    get: operation({
      summary: 'List venue bookings', permission: 'manage_bookings',
      parameters: [...pagination, { name: 'status', in: 'query', schema: { type: 'string', enum: bookingStatuses } }],
      statuses: { 200: 'Paginated bookings' },
    }),
  },
  [`${root}/bookings/availability`]: {
    get: operation({
      summary: 'Read slots for an admin booking', permission: 'walk_in_entry or manage_bookings according to kind',
      parameters: [
        { name: 'date', in: 'query', required: true, schema: date, example: '{{slotDate}}' },
        { name: 'kind', in: 'query', required: true, schema: { type: 'string', enum: ['walk_in', 'admin_block'] }, example: 'walk_in' },
      ],
      statuses: { 200: 'Venue-local slots for the selected operation' },
    }),
  },
  [`${root}/bookings/walk-in/price-preview`]: {
    post: operation({
      summary: 'Quote a walk-in', permission: 'walk_in_entry', properties: selection,
      required: Object.keys(selection), statuses: { 200: 'Server quote and currency' },
    }),
  },
  [`${root}/bookings/walk-in`]: {
    post: operation({
      summary: 'Record a walk-in and cash payment', permission: 'walk_in_entry', parameters: [keyHeader], properties: walkIn,
      required: Object.keys(walkIn).filter((key) => key !== 'notes'), statuses: { 200: 'Existing matching booking', 201: 'Recorded walk-in' },
    }),
  },
  [`${root}/bookings/block`]: {
    post: operation({
      summary: 'Block court slots', permission: 'manage_bookings', parameters: [keyHeader],
      properties: { ...selection, reason: { type: 'string', maxLength: 500, example: 'Court maintenance' } },
      required: [...Object.keys(selection), 'reason'], statuses: { 200: 'Existing matching block', 201: 'Created court block' },
    }),
  },
};
