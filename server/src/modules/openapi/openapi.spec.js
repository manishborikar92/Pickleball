import { adminOperationsPaths } from './admin-operations.spec.js';
import { adminUsersPaths } from './admin-users.spec.js';
import { REFRESH_COOKIE_NAME } from '../auth/auth.utils.js';

const lifecyclePassword = { type: 'string', format: 'password', example: '{{newAdminPassword}}' };
const lifecycleConfirmation = {
  token: { type: 'string', description: 'Single-use token from the email', example: '{{adminLifecycleToken}}' },
  password: lifecyclePassword,
  password_confirm: lifecyclePassword,
};
const lifecycleEmail = { type: 'string', format: 'email', example: '{{adminEmail}}' };

const adminLifecycleOperation = ({ summary, description, properties, responses, authorized = false }) => ({
  tags: ['Auth'],
  summary,
  description,
  ...(authorized ? { security: [{ bearerAuth: [] }] } : {}),
  requestBody: {
    required: true,
    content: {
      'application/json': {
        schema: {
          type: 'object', properties, required: Object.keys(properties).filter((key) => key !== 'resend'),
        },
      },
    },
  },
  responses: Object.fromEntries(Object.entries(responses).map(([status, description]) => [
    status, {
      description,
      content: {
        'application/json': {
          schema: { $ref: `#/components/schemas/${Number(status) < 400 ? 'ApiSuccess' : 'ApiError'}` },
        },
      },
    },
  ])),
});

export const createOpenApiSpec = ({ config } = {}) => {
  const apiPrefix = config?.app?.apiPrefix || '/api/v1';

  return {
    openapi: '3.0.3',
    info: {
      title: 'Pickleball Platform API',
      version: '1.0.0',
      description: 'Versioned API for booking, authentication, onboarding, and operations.',
    },
    servers: [
      { url: apiPrefix },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        refreshCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: REFRESH_COOKIE_NAME,
        },
      },
      schemas: {
        ApiSuccess: {
          type: 'object',
          required: ['success', 'message', 'data'],
          properties: {
            success: { type: 'boolean', example: true },
            message: { type: 'string', example: 'Success' },
            data: { type: 'object' },
          },
        },
        ApiError: {
          type: 'object',
          required: ['success', 'message', 'data'],
          properties: {
            success: { type: 'boolean', example: false },
            message: { type: 'string', example: 'Error message details' },
            data: { type: 'object' },
          },
        },
        BookingSummary: {
          type: 'object',
          required: ['id', 'court_names', 'venue', 'slot_date', 'session_start_time', 'session_end_time', 'status', 'total_amount', 'has_review'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            court_names: { type: 'array', items: { type: 'string' } },
            venue: { type: 'object', nullable: true, properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' }, slug: { type: 'string' } } },
            slot_date: { type: 'string', format: 'date' },
            session_start_time: { type: 'string', example: '09:00' },
            session_end_time: { type: 'string', example: '10:00' },
            status: { type: 'string' }, total_amount: { type: 'number' }, has_review: { type: 'boolean' },
            pending_reward_id: { type: 'string', format: 'uuid', nullable: true },
          },
        },
        ActiveBookingHold: {
          type: 'object',
          required: ['id', 'expires_at', 'venue', 'court_names', 'slot_date', 'session_start_time', 'session_end_time'],
          properties: {
            id: { type: 'string', format: 'uuid' }, expires_at: { type: 'string', format: 'date-time' },
            venue: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' }, slug: { type: 'string' } } },
            court_names: { type: 'array', items: { type: 'string' } },
            slot_date: { type: 'string', format: 'date' },
            session_start_time: { type: 'string', example: '09:00' },
            session_end_time: { type: 'string', example: '10:00' },
          },
        },
        BookingHistoryPagination: {
          type: 'object', required: ['page', 'limit', 'total'], additionalProperties: false,
          properties: {
            page: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
            limit: { type: 'integer', minimum: 1, maximum: 100 },
            total: { type: 'integer', minimum: 0 },
          },
        },
        Pagination: {
          type: 'object', required: ['page', 'limit', 'total'],
          properties: { page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, total_pages: { type: 'integer' } },
        },
        VenueAvailability: {
          type: 'object', required: ['date', 'booking_window', 'venue_closed', 'courts'],
          properties: {
            date: { type: 'string', format: 'date' },
            booking_window: { type: 'object', required: ['today', 'last_bookable_date'], properties: { today: { type: 'string', format: 'date' }, last_bookable_date: { type: 'string', format: 'date' } } },
            venue_closed: { type: 'boolean', description: 'A full-day venue-wide closure applies on the requested date.' },
            courts: { type: 'array', items: {
              type: 'object', required: ['court_id', 'court_name', 'environment', 'slot_duration_mins', 'schedule', 'slots'],
              properties: {
                court_id: { type: 'string', format: 'uuid' }, court_name: { type: 'string' }, environment: { type: 'string', enum: ['indoor', 'outdoor'] },
                slot_duration_mins: { type: 'integer', enum: [30, 60, 90, 120] },
                schedule: {
                  type: 'object', required: ['status', 'effective_hours', 'unavailable_reason'], additionalProperties: false,
                  properties: {
                    status: { type: 'string', enum: ['regular', 'modified_hours', 'closed', 'unavailable'] },
                    effective_hours: {
                      type: 'object', nullable: true, required: ['open_time', 'close_time'], additionalProperties: false,
                      description: 'Effective venue-local hours, including windows too short for a full slot. Null for closures or unusable schedules without a valid window.',
                      properties: {
                        open_time: { type: 'string', example: '09:00' }, close_time: { type: 'string', example: '12:00' },
                      },
                    },
                    unavailable_reason: { type: 'string', enum: ['no_usable_schedule', 'window_too_short', null], nullable: true },
                  },
                },
                slots: { type: 'array', items: { type: 'object', required: ['start_time', 'end_time', 'status'], properties: {
                  start_time: { type: 'string', example: '09:00' }, end_time: { type: 'string', example: '09:30' },
                  status: { type: 'string', enum: ['available', 'booked', 'blocked', 'pending', 'past'] }, unit_price: { type: 'number', minimum: 0 },
                } } },
              },
            } },
          },
        },
        NotificationLogRow: {
          type: 'object', required: ['id', 'booking_id', 'wallet_transaction_id', 'user', 'type', 'status'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            booking_id: { type: 'string', format: 'uuid', nullable: true },
            wallet_transaction_id: { type: 'string', format: 'uuid', nullable: true },
            user: { type: 'object', nullable: true, properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string', nullable: true }, phone: { type: 'string', nullable: true } } },
            type: { type: 'string' }, status: { type: 'string' }, attempts: { type: 'integer' },
            scheduled_for: { type: 'string', format: 'date-time' }, sent_at: { type: 'string', format: 'date-time', nullable: true },
            provider: { type: 'string', nullable: true }, last_error: { type: 'string', nullable: true }, created_at: { type: 'string', format: 'date-time' },
            booking: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, slot_date: { type: 'string', format: 'date-time' }, session_start_time: { type: 'string' }, session_end_time: { type: 'string' } } },
          },
        },
        OtpSendResponse: {
          type: 'object',
          required: ['phone', 'expires_in_seconds', 'resend_after_seconds'],
          properties: {
            phone: { type: 'string', example: '+919876543210' },
            expires_in_seconds: { type: 'integer', example: 300 },
            resend_after_seconds: { type: 'integer', minimum: 1, example: 30 },
            sandbox_otp: { type: 'string', example: '123456' },
          },
        },
        AuthResponse: {
          type: 'object',
          required: ['access_token', 'expires_in', 'user'],
          properties: {
            access_token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
            expires_in: { type: 'integer', example: 900 },
            user: {
              type: 'object',
              required: ['id', 'name', 'role', 'permissions', 'onboarding_complete'],
              properties: {
                id: { type: 'string', example: 'user-1' },
                phone: { type: 'string', nullable: true, example: '+919876543210' },
                email: { type: 'string', format: 'email', example: 'manager@baselinearena.in' },
                name: { type: 'string', nullable: true, example: 'Ravi Kumar' },
                role: { type: 'string', example: 'customer' },
                permissions: {
                  type: 'array',
                  items: { type: 'string', example: 'view_own_bookings' },
                },
                onboarding_complete: { type: 'boolean', example: true },
                force_password_change: { type: 'boolean', description: 'Present for admin password sessions' },
                is_new_user: { type: 'boolean', example: false },
              },
            },
            next_step: { type: 'string', example: 'admin_dashboard' },
          },
        },
        CustomerOtpResponse: {
          type: 'object',
          required: ['access_token', 'expires_in', 'user', 'next_step'],
          properties: {
            access_token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
            expires_in: { type: 'integer', example: 900 },
            user: {
              type: 'object',
              required: ['id', 'phone', 'name', 'role', 'permissions', 'onboarding_complete', 'is_new_user'],
              properties: {
                id: { type: 'string', example: 'user-1' },
                phone: { type: 'string', example: '+919876543210' },
                name: { type: 'string', nullable: true, example: 'Asha Mehta' },
                role: { type: 'string', enum: ['customer'], example: 'customer' },
                permissions: {
                  type: 'array', minItems: 1, maxItems: 1,
                  items: { type: 'string', enum: ['view_own_bookings'] },
                },
                onboarding_complete: { type: 'boolean', example: true },
                is_new_user: { type: 'boolean', example: false },
              },
            },
            next_step: { type: 'string', enum: ['complete_onboarding', 'resume_booking'], example: 'resume_booking' },
          },
        },
        OtpRateLimitError: {
          allOf: [
            { $ref: '#/components/schemas/ApiError' },
            {
              type: 'object',
              properties: {
                data: {
                  type: 'object',
                  properties: {
                    code: { type: 'string', enum: ['OTP_COOLDOWN', 'OTP_RATE_LIMITED'] },
                    retry_after_seconds: { type: 'integer', minimum: 1, example: 18 },
                  },
                },
              },
            },
          ],
        },
        UserProfile: {
          type: 'object',
          required: ['id', 'phone', 'name', 'onboarding_complete', 'role', 'venue_roles', 'permissions'],
          properties: {
            id: { type: 'string', example: 'user-1' },
            phone: { type: 'string', nullable: true, example: '+919876543210' },
            name: { type: 'string', nullable: true, example: 'Asha Mehta' },
            onboarding_complete: { type: 'boolean', example: true },
            force_password_change: { type: 'boolean', description: 'Present for admin password sessions' },
            role: { type: 'string', example: 'customer' },
            venue_roles: {
              type: 'array',
              items: {
                type: 'object',
                required: ['venue_id', 'role'],
                properties: {
                  venue_id: { type: 'string', example: 'venue-1' },
                  venue_name: { type: 'string', example: 'Baseline Arena Besa' },
                  role: { type: 'string', example: 'manager' },
                  permissions: { type: 'array', items: { type: 'string' }, example: ['edit_schedule', 'manage_bookings'] },
                },
              },
            },
            permissions: {
              type: 'array',
              items: { type: 'string', example: 'view_own_bookings' },
            },
          },
        },
        OnboardingResponse: {
          type: 'object',
          required: ['user', 'next_step'],
          properties: {
            user: { $ref: '#/components/schemas/UserProfile' },
            next_step: { type: 'string', example: 'resume_booking' },
          },
        },
        RewardMechanismConfig: {
          type: 'object',
          required: ['prizes'],
          properties: {
            card_theme: { type: 'string', example: 'court_green' },
            segment_count: { type: 'integer', minimum: 2, maximum: 12, example: 8 },
            prizes: {
              type: 'array',
              minItems: 1,
              maxItems: 20,
              items: {
                type: 'object',
                required: ['id', 'label', 'type', 'probability'],
                properties: {
                  id: { type: 'string', example: 'p1' },
                  label: { type: 'string', example: 'Free Iced Coffee at the Baseline Café' },
                  type: { type: 'string', enum: ['no_prize', 'voucher'] },
                  probability: { type: 'number', example: 0.25 },
                  terms: { type: 'string', maxLength: 500, description: 'Voucher smallprint shown to the customer', example: 'Show this voucher at the café counter. One per visit.' },
                  validity_days: { type: 'integer', minimum: 1, maximum: 365, description: 'Redemption window after reveal (voucher prizes; default 30)', example: 14 },
                },
              },
            },
          },
        },
        RewardMechanismInput: {
          type: 'object',
          required: ['name', 'type', 'config'],
          properties: {
            name: { type: 'string', example: 'Post-Booking Scratch Card' },
            type: { type: 'string', enum: ['scratch_card'] },
            trigger_event: { type: 'string', enum: ['booking_confirmed'], default: 'booking_confirmed' },
            instance_expiry_days: { type: 'integer', minimum: 1, maximum: 365, default: 7 },
            is_active: { type: 'boolean', default: false },
            valid_from: { type: 'string', format: 'date-time' },
            valid_until: { type: 'string', format: 'date-time' },
            config: { $ref: '#/components/schemas/RewardMechanismConfig' },
          },
        },
        NotificationSettings: {
          type: 'object',
          required: ['venue_id', 'reminders_enabled', 'review_requests_enabled'],
          properties: {
            id: { type: 'string', format: 'uuid', nullable: true },
            venue_id: { type: 'string', format: 'uuid' },
            transport_mode: { type: 'string', enum: ['dry_run', 'live'] },
            reminders_enabled: { type: 'boolean', default: false, description: 'T-24h + T-2h WhatsApp reminders before a session' },
            review_requests_enabled: { type: 'boolean', default: false, description: 'Post-session WhatsApp review request linking /review/{bookingId}' },
            updated_at: { type: 'string', format: 'date-time', nullable: true },
          },
        },
      },
    },
    paths: {
      ...adminOperationsPaths,
      ...adminUsersPaths,
      '/': {
        get: {
          tags: ['Meta'],
          summary: 'API root metadata',
          responses: {
            200: {
              description: 'API metadata',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'Pickleball Platform API' },
                      data: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      [`/health`]: {
        get: {
          tags: ['Health'],
          summary: 'Service health',
          responses: {
            200: {
              description: 'Healthy',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'Health checks passed' },
                      data: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      [`/live`]: {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          responses: {
            200: {
              description: 'Process is alive',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'Alive' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      [`/ready`]: {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe',
          responses: {
            200: {
              description: 'Ready to serve traffic',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      message: { type: 'string', example: 'Ready' },
                    },
                  },
                },
              },
            },
            503: {
              description: 'Not ready',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ApiError',
                  },
                },
              },
            },
          },
        },
      },
      [`/auth/otp/send`]: {
        post: {
          tags: ['Auth'],
          summary: 'Send customer OTP',
          description: 'Sends a new customer login OTP. Requests for the same phone are subject to a 30-second cooldown.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['phone'],
                  properties: { phone: { type: 'string', example: '+919876543210' } },
                },
              },
            },
          },
          responses: {
            200: {
              description: 'OTP sent successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/OtpSendResponse' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            400: {
              description: 'Invalid phone or active per-phone cooldown (OTP_COOLDOWN with retry_after_seconds)',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                  examples: {
                    cooldown: {
                      value: {
                        success: false, message: 'Please wait 18 seconds before requesting a new OTP.',
                        data: { code: 'OTP_COOLDOWN', retry_after_seconds: 18 },
                      },
                    },
                  },
                },
              },
            },
            429: {
              description: 'OTP request rate limit exceeded',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/OtpRateLimitError' } } },
            },
          },
        },
      },
      [`/auth/otp/verify`]: {
        post: {
          tags: ['Auth'],
          summary: 'Verify customer OTP and create session',
          description: 'Verifies only the latest unused customer login OTP and creates a customer-scoped session, including for identities with venue admin assignments.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['phone', 'otp'],
                  properties: {
                    phone: { type: 'string', example: '+919876543210' },
                    otp: { type: 'string', example: '123456' },
                  },
                },
              },
            },
          },
          responses: {
            200: {
              description: 'Session created successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/CustomerOtpResponse' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            400: {
              description: 'Invalid, expired, already consumed OTP, failed attempt limit, or invalid parameters',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
            429: {
              description: 'OTP request rate limit exceeded',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/OtpRateLimitError' } } },
            },
          },
        },
      },
      [`/auth/admin/login`]: {
        post: {
          tags: ['Auth'],
          summary: 'Login admin user and create session',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: lifecycleEmail,
                    password: { type: 'string', format: 'password', example: '{{adminPassword}}' },
                  },
                },
              },
            },
          },
          responses: {
            200: {
              description: 'Admin session created successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/AuthResponse' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            401: {
              description: 'Invalid credentials',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
            403: {
              description: 'Account suspended or not activated',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
            423: {
              description: 'Account locked due to consecutive failures',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
      },
      '/auth/admin/invitations': {
        post: adminLifecycleOperation({
          summary: 'Invite an administrator',
          description: 'Requires a super_admin password session at the requested venue. Creates an invited account and queues a 72-hour link. Explicit resend can reopen a matching revoked or withdrawn invitation.',
          properties: {
            email: lifecycleEmail,
            name: { type: 'string', example: 'New Administrator' },
            venue_id: { type: 'string', format: 'uuid', example: '{{venueId}}' },
            role: { type: 'string', enum: ['staff', 'manager', 'super_admin'], example: 'staff' },
            resend: { type: 'boolean', example: false },
          },
          authorized: true,
          responses: {
            200: 'Existing invitation', 201: 'Account created and invitation queued', 202: 'Replacement invitation queued',
            400: 'Invalid input', 401: 'Invalid session', 403: 'Insufficient privilege or FORCE_PASSWORD_CHANGE_REQUIRED',
            409: 'EMAIL_ALREADY_EXISTS or INVITATION_REVOKED', 429: 'Rate limited', 503: 'Admin email temporarily unavailable',
          },
        }),
      },
      '/auth/admin/activate': {
        post: adminLifecycleOperation({
          summary: 'Activate an invited admin account',
          description: 'Consumes a 72-hour invitation token and sets the initial password. Sign in afterward.',
          properties: lifecycleConfirmation,
          responses: { 200: 'Account activated', 400: 'INVALID_ACTIVATION_TOKEN or password validation failed', 429: 'Rate limited' },
        }),
      },
      '/auth/admin/forgot-password': {
        post: adminLifecycleOperation({
          summary: 'Request an admin password reset link',
          description: 'Returns the same response for all validly formed addresses. Eligible accounts can receive a one-hour link.',
          properties: { email: lifecycleEmail },
          responses: { 200: 'Generic acknowledgement', 400: 'Invalid email format', 429: 'Rate limited', 503: 'Admin email temporarily unavailable' },
        }),
      },
      '/auth/admin/reset-password': {
        post: adminLifecycleOperation({
          summary: 'Reset an admin password',
          description: 'Consumes a one-hour reset token, updates the password, and revokes prior sessions. Sign in afterward.',
          properties: lifecycleConfirmation,
          responses: { 200: 'Password reset', 400: 'INVALID_RESET_TOKEN or password validation failed', 429: 'Rate limited' },
        }),
      },
      '/auth/admin/change-password': {
        post: adminLifecycleOperation({
          summary: 'Change the signed-in admin password',
          description: 'Also available to an admin forced to change passwords. Returns a new access token and refresh cookie.',
          properties: {
            current_password: { type: 'string', format: 'password', example: '{{adminPassword}}' },
            new_password: lifecyclePassword,
            new_password_confirm: lifecyclePassword,
          },
          authorized: true,
          responses: {
            200: 'Password changed and replacement session issued', 400: 'Invalid current or new password',
            401: 'Invalid session', 403: 'Admin password session required', 429: 'Rate limited',
          },
        }),
      },
      [`/auth/refresh`]: {
        post: {
          tags: ['Auth'],
          summary: 'Rotate refresh token and issue a new access token',
          security: [{ refreshCookie: [] }],
          responses: {
            200: {
              description: 'Session refreshed successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/AuthResponse' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            401: {
              description: 'Invalid refresh token or cookie',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
      },
      [`/auth/logout`]: {
        post: {
          tags: ['Auth'],
          summary: 'Logout current device',
          security: [{ refreshCookie: [] }],
          responses: {
            200: {
              description: 'Logged out successfully',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiSuccess' },
                },
              },
            },
          },
        },
      },
      [`/auth/logout-all`]: {
        post: {
          tags: ['Auth'],
          summary: 'Logout all devices',
          security: [{ bearerAuth: [] }],
          responses: {
            200: {
              description: 'All sessions revoked successfully',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiSuccess' },
                },
              },
            },
            401: {
              description: 'Unauthorized access',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
      },
      [`/auth/onboarding`]: {
        post: {
          tags: ['Onboarding'],
          summary: 'Complete customer onboarding',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: { name: { type: 'string', example: 'Asha Mehta' } },
                },
              },
            },
          },
          responses: {
            200: {
              description: 'Onboarding completed successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/OnboardingResponse' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            401: {
              description: 'Unauthorized access',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
      },
      [`/users/me`]: {
        get: {
          tags: ['Users'],
          summary: 'Get current user profile',
          security: [{ bearerAuth: [] }],
          responses: {
            200: {
              description: 'Current user profile fetched successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/UserProfile' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            401: {
              description: 'Unauthorized access',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
        patch: {
          tags: ['Users'],
          summary: 'Update the current user profile',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['name'],
                  properties: {
                    name: {
                      type: 'string',
                      minLength: 2,
                      maxLength: 100,
                      example: 'Asha Mehta',
                    },
                  },
                },
              },
            },
          },
          responses: {
            200: {
              description: 'Current user profile updated successfully',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      { $ref: '#/components/schemas/ApiSuccess' },
                      {
                        type: 'object',
                        properties: {
                          data: { $ref: '#/components/schemas/UserProfile' },
                        },
                      },
                    ],
                  },
                },
              },
            },
            400: {
              description: 'Invalid or unsupported profile fields',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
            401: {
              description: 'Unauthorized access',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
            403: {
              description: 'Onboarding must be completed before profile updates',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ApiError' },
                },
              },
            },
          },
        },
      },
      [`/users/me/bookings`]: {
        get: {
          tags: ['Users'],
          summary: 'List current user bookings',
          description: 'Requires onboarding. Returns the authenticated user’s bookings in descending reservation date and start time, with ascending booking ID as the final ordering field. Out-of-range pages return an empty data array with the requested page, limit and filtered total.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'group', in: 'query', example: 'past', description: 'Upcoming includes ongoing sessions and orders by start instant ascending.', schema: { type: 'string', enum: ['upcoming', 'past', 'cancelled'] } },
            { name: 'status', in: 'query', example: 'completed', schema: { type: 'string', enum: ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled', 'walk_in'] } },
            { name: 'page', in: 'query', example: 2, schema: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER, default: 1 } },
            { name: 'limit', in: 'query', example: 20, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            200: {
              description: 'Owner-scoped booking history',
              content: { 'application/json': { schema: {
                type: 'object', required: ['success', 'message', 'data', 'meta'],
                properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { type: 'array', items: { $ref: '#/components/schemas/BookingSummary' } }, meta: { type: 'object', required: ['pagination'], properties: { pagination: { $ref: '#/components/schemas/BookingHistoryPagination' } } } },
              } } },
            },
            400: { description: 'Invalid status or pagination parameters', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            401: { description: 'Unauthorized access', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            403: { description: 'Onboarding incomplete or password change required', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      ['/users/me/overview']: {
        get: {
          tags: ['Users'], summary: 'Get current customer overview', security: [{ bearerAuth: [] }],
          responses: {
            200: { description: 'All-history totals, wallet balance and up to four upcoming and recent bookings', content: { 'application/json': { schema: {
              type: 'object', properties: { data: { type: 'object', properties: {
                active_holds: { type: 'array', maxItems: 2, items: { $ref: '#/components/schemas/ActiveBookingHold' } },
                upcoming_count: { type: 'integer' }, completed_count: { type: 'integer' },
                pending_reward_count: { type: 'integer' }, wallet_balance: { type: 'number' },
                upcoming_bookings: { type: 'array', items: { $ref: '#/components/schemas/BookingSummary' } },
                recent_bookings: { type: 'array', items: { $ref: '#/components/schemas/BookingSummary' } },
              } } },
            } } } },
            401: { description: 'Authentication required' }, 403: { description: 'Onboarding required' },
          },
        },
      },
      ['/users/me/active-holds']: {
        get: {
          tags: ['Users'], summary: 'List current customer payment holds', security: [{ bearerAuth: [] }],
          description: 'Requires onboarding. Returns up to two unexpired online holds belonging to the authenticated user, soonest expiry first.',
          responses: {
            200: { description: 'Owner-scoped payment holds', content: { 'application/json': { schema: {
              type: 'object', required: ['success', 'message', 'data'], properties: {
                success: { type: 'boolean' }, message: { type: 'string' },
                data: { type: 'array', maxItems: 2, items: { $ref: '#/components/schemas/ActiveBookingHold' } },
              },
            } } } },
            401: { description: 'Authentication required' }, 403: { description: 'Onboarding required' },
          },
        },
      },
      ['/users/me/wallet/transactions']: {
        get: {
          tags: ['Users'], summary: 'List current user wallet transactions', security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'page', in: 'query', example: 1, schema: { type: 'integer', minimum: 1, maximum: 10000000, default: 1 } },
            { name: 'limit', in: 'query', example: 20, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'type', in: 'query', example: 'credit_issued', schema: { type: 'string', enum: ['credit_issued', 'credit_redeemed'] } },
          ],
          responses: {
            200: { description: 'Owner-scoped ledger, newest first', content: { 'application/json': { schema: {
              type: 'object', properties: {
                data: { type: 'array', items: { type: 'object', properties: {
                  id: { type: 'string', format: 'uuid' }, type: { type: 'string', enum: ['credit_issued', 'credit_redeemed'] },
                  amount: { type: 'number' }, balance_after: { type: 'number' },
                  reason: { type: 'string', nullable: true }, created_at: { type: 'string', format: 'date-time' },
                } } },
                meta: { type: 'object', properties: { pagination: { $ref: '#/components/schemas/BookingHistoryPagination' } } },
              },
            } } } },
            400: { description: 'Invalid pagination or type' }, 401: { description: 'Authentication required' },
            403: { description: 'Onboarding required' },
          },
        },
      },
      [`/users/me/wallet`]: {
        get: {
          tags: ['Users'],
          summary: 'Get wallet balance',
          security: [{ bearerAuth: [] }],
          responses: {
            200: {
              description: 'Current wallet balance',
              content: { 'application/json': { schema: { type: 'object', properties: {
                data: { type: 'object', required: ['balance'], properties: { balance: { type: 'number' } } },
              } } } },
            },
            401: { description: 'Unauthorized access', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/venues/{venueId}`]: {
        get: {
          tags: ['Venues'],
          summary: 'Get venue by ID',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: { description: 'Venue details', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Venue not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/venues/slug/{slug}`]: {
        get: {
          tags: ['Venues'],
          summary: 'Get venue by slug',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string', example: 'besa-nagpur' } },
          ],
          responses: {
            200: { description: 'Venue details', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Venue not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/venues/{venueId}/availability`]: {
        get: {
          tags: ['Venues'],
          summary: 'Get venue court availability for a date',
          description: 'Includes the venue closure flag, per-court schedule status and venue-local effective hours. Unavailable courts have a public reason code. Timed exceptions mark overlapping slots blocked. Internal exception notes are private.',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'date', in: 'query', required: true, example: '{{slotDate}}', schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            200: { description: 'Generated availability with schedule statuses, effective hours, slot durations, and server prices', content: { 'application/json': { schema: { type: 'object', required: ['success', 'message', 'data'], properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { $ref: '#/components/schemas/VenueAvailability' } } } } } },
            400: { description: 'Invalid date or outside booking window', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Invalid price configuration', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/bookings/price-preview`]: {
        post: {
          tags: ['Bookings'],
          summary: 'Preview authoritative booking price',
          description: 'With a coupon, optional bearer authentication checks the signed-in customer’s per-phone limit. A guest quote can return coupon_check_pending. Holding or confirming a booking revalidates eligibility.',
          security: [{}, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                example: { venue_id: '{{venueId}}', court_ids: ['{{courtId}}'], slot_date: '{{slotDate}}', slot_start_times: ['11:00'] },
                schema: {
                  type: 'object',
                  required: ['venue_id', 'court_ids', 'slot_date', 'slot_start_times'],
                  properties: {
                    venue_id: { type: 'string', format: 'uuid', example: '11111111-1111-4111-8111-111111111111' },
                    court_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
                    slot_date: { type: 'string', format: 'date', example: '2026-06-18' },
                    slot_start_times: { type: 'array', items: { type: 'string', example: '09:00' } },
                    coupon_code: { type: 'string', example: 'FIRST10' },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Authoritative quote', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Invalid selection, COUPON_INVALID, or COUPON_LIMIT_REACHED', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Selection conflict or PRICE_OUT_OF_RANGE', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/bookings/hold`]: {
        post: {
          tags: ['Bookings'],
          summary: 'Create an atomic pending booking hold',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', format: 'uuid', example: '{{idempotencyKey}}' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                example: { venue_id: '{{venueId}}', court_ids: ['{{courtId}}'], slot_date: '{{slotDate}}', slot_start_times: ['11:00'] },
                schema: {
                  type: 'object',
                  required: ['venue_id', 'court_ids', 'slot_date', 'slot_start_times'],
                  properties: {
                    venue_id: { type: 'string', format: 'uuid', example: '11111111-1111-4111-8111-111111111111' },
                    court_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
                    slot_date: { type: 'string', format: 'date', example: '2026-06-18' },
                    slot_start_times: { type: 'array', items: { type: 'string', example: '09:00' } },
                    coupon_code: { type: 'string', example: 'FIRST10' },
                  },
                },
              },
            },
          },
          responses: {
            201: { description: 'Hold created', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Invalid selection, COUPON_INVALID, or COUPON_LIMIT_REACHED', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Slot conflict', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            429: { description: 'Active hold limit exceeded', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/bookings/{bookingId}`]: {
        get: {
          tags: ['Bookings'],
          summary: 'Get an owner-scoped booking',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: { description: 'Booking details', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Booking not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/bookings/{bookingId}/waiver`]: {
        post: {
          tags: ['Bookings'],
          summary: 'Record liability waiver acceptance',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['time_acknowledged', 'policy_accepted'],
                  properties: {
                    time_acknowledged: { type: 'boolean', example: true },
                    policy_accepted: { type: 'boolean', example: true },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Waiver accepted', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Waiver fields must both be true', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/bookings/{bookingId}/initiate-payment`]: {
        post: {
          tags: ['Bookings'],
          summary: 'Initiate or resume payment for a held booking',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'bookingId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    use_wallet_credits: { type: 'boolean', example: true },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Payment initiated or booking confirmed by wallet', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            202: { description: 'Order preparation or payment confirmation pending' },
            400: { description: 'COUPON_INVALID or COUPON_LIMIT_REACHED', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            410: { description: 'Booking hold expired', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            422: { description: 'Waiver required', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      ['/payments/{paymentId}']: {
        get: {
          tags: ['Payments'],
          summary: 'Get the current payment status for your booking',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { 200: { description: 'Current payment and booking statuses, with coupon_rejection_code when applicable' }, 404: { description: 'Payment not found' } },
        },
      },
      ['/payments/{paymentId}/verify']: {
        post: {
          tags: ['Payments'],
          summary: 'Verify a Razorpay Checkout response for your booking',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object', required: ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature'],
            properties: {
              razorpay_order_id: { type: 'string', example: 'order_Example123' },
              razorpay_payment_id: { type: 'string', example: 'pay_Example123' },
              razorpay_signature: { type: 'string', description: 'HMAC signature returned by Checkout', pattern: '^[a-fA-F0-9]{64}$' },
            },
          } } } },
          responses: {
            200: { description: 'Verified capture recorded' }, 202: { description: 'Awaiting captured payment' },
            400: { description: 'Invalid checkout signature, COUPON_INVALID, or COUPON_LIMIT_REACHED. A captured payment rejected for coupon eligibility enters refund processing.' }, 404: { description: 'Payment not found' },
          },
        },
      },
      ['/payments/webhooks/razorpay']: {
        post: {
          tags: ['Payments'],
          summary: 'Accept a signed Razorpay event',
          parameters: [
            { name: 'X-Razorpay-Signature', in: 'header', required: true, schema: { type: 'string' } },
            { name: 'X-Razorpay-Event-Id', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: {
            204: { description: 'Event durably accepted, already received, or outside the supported event types' },
            400: { description: 'Malformed webhook event' }, 401: { description: 'Invalid signature' },
          },
        },
      },
      ['/admin/venues/{venueId}/payments/{paymentId}/refunds']: {
        post: {
          tags: ['Admin Operations'],
          summary: 'Request an exceptional Razorpay refund',
          description: 'Requires a venue-scoped admin-password session with issue_credits.',
          security: [{ bearerAuth: [] }],
          parameters: [
            ...['venueId', 'paymentId'].map((name) => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } })),
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object', required: ['reason'], properties: {
              amount_minor: { type: 'integer', minimum: 100, example: 5000 },
              reason: { type: 'string', minLength: 5, maxLength: 255, example: 'Refund an unapplied capture' },
            },
          } } } },
          responses: {
            200: { description: 'Existing matching request' }, 202: { description: 'Refund queued' },
            403: { description: 'Venue permission required' }, 404: { description: 'Payment not found' },
            409: { description: 'Payment or request cannot be refunded' }, 422: { description: 'Invalid refundable amount' },
          },
        },
      },
      ['/admin/venues/{venueId}/payments/{paymentId}/refunds/{refundId}']: {
        get: {
          tags: ['Admin Operations'],
          summary: 'Get a venue refund status',
          security: [{ bearerAuth: [] }],
          parameters: ['venueId', 'paymentId', 'refundId'].map((name) => ({
            name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' },
          })),
          responses: { 200: { description: 'Refund status' }, 403: { description: 'Venue permission required' }, 404: { description: 'Refund not found' } },
        },
      },
      [`/reviews`]: {
        post: {
          tags: ['Reviews'],
          summary: 'Submit a review for a completed booking',
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['booking_id', 'rating'],
                  properties: {
                    booking_id: { type: 'string', format: 'uuid', example: '44444444-4444-4444-8444-444444444444' },
                    rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                    comment: { type: 'string', maxLength: 1000, example: 'Great court, fast surface.' },
                  },
                },
              },
            },
          },
          responses: {
            201: { description: 'Review submitted', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Booking not completed or invalid payload', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            404: { description: 'Booking not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'A review already exists for this booking', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
        get: {
          tags: ['Reviews'],
          summary: 'List published reviews for a venue',
          parameters: [
            { name: 'venue_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: {
            200: { description: 'Published reviews with rating summary', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Missing or invalid venue_id', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/reviews/me`]: {
        get: {
          tags: ['Reviews'],
          summary: 'Get the authenticated user\'s review for a booking',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'booking_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: { description: 'The caller\'s review for the booking', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Review not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/reviews/moderation`]: {
        get: {
          tags: ['Reviews'],
          summary: 'List all reviews (published and unpublished) for a managed venue',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venue_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
            { name: 'is_published', in: 'query', required: false, schema: { type: 'boolean' } },
          ],
          responses: {
            200: { description: 'Moderation view of venue reviews', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            403: { description: 'Missing manage_bookings permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/reviews/{reviewId}`]: {
        patch: {
          tags: ['Reviews'],
          summary: 'Moderate a review (publish or unpublish)',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'reviewId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['is_published'],
                  properties: {
                    is_published: { type: 'boolean', example: false },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Review moderation state updated', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Review not found or not manageable by the caller', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/rewards/instances`]: {
        get: {
          tags: ['Rewards'],
          summary: 'List the authenticated user\'s reward instances',
          description: 'The outcome field is omitted for pending instances — it is only returned after reveal.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'page', in: 'query', example: 1, schema: { type: 'integer', minimum: 1, maximum: 10000000, default: 1 } },
            { name: 'limit', in: 'query', example: 20, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'booking_id', in: 'query', example: '{{bookingId}}', schema: { type: 'string', format: 'uuid' } },
            { name: 'status', in: 'query', example: 'pending', required: false, schema: { type: 'string', enum: ['pending', 'revealed', 'expired'] } },
          ],
          responses: {
            200: { description: 'The caller\'s reward instances', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
          },
        },
      },
      [`/rewards/instances/{instanceId}`]: {
        get: {
          tags: ['Rewards'],
          summary: 'Get a single owned reward instance',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'instanceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: { description: 'The reward instance (outcome hidden while pending)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Reward not found or not owned by the caller (REWARD_NOT_FOUND)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/rewards/instances/{instanceId}/reveal`]: {
        post: {
          tags: ['Rewards'],
          summary: 'Reveal a pending reward instance',
          description: 'Validates ownership, pending status, and non-expiry. A voucher prize is materialized atomically: a unique voucher code and redemption window are issued in the same transaction. The outcome is returned to the client for the first time.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'instanceId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: { description: 'Reward revealed with outcome and voucher detail', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Reward not found or not owned by the caller (REWARD_NOT_FOUND)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Reward already revealed (REWARD_ALREADY_REVEALED)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            410: { description: 'Reward has expired (REWARD_EXPIRED)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/reward-instances`]: {
        get: {
          tags: ['Rewards'],
          summary: 'List reward instances for a managed venue',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'search', in: 'query', example: 'Coffee', schema: { type: 'string', maxLength: 80 } },
            { name: 'sort', in: 'query', example: 'expiresAt', schema: { type: 'string', enum: ['userName', 'expiresAt'] } },
            { name: 'direction', in: 'query', example: 'asc', schema: { type: 'string', enum: ['asc', 'desc'] } },
            { name: 'status', in: 'query', example: 'revealed', required: false, schema: { type: 'string', enum: ['pending', 'revealed', 'expired'] } },
            { name: 'mechanism_id', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            { name: 'voucher_code', in: 'query', required: false, schema: { type: 'string', maxLength: 20 } },
            { name: 'redeemed', in: 'query', required: false, schema: { type: 'boolean' } },
            { name: 'page', in: 'query', example: 1, required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', example: 20, required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            200: { description: 'Moderation view of venue reward instances', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            403: { description: 'Missing manage_bookings permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/reward-instances/{id}/expiration`]: {
        post: {
          tags: ['Rewards'],
          summary: 'Manually expire a pending reward instance',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{instanceId}}' } },
          ],
          responses: {
            200: { description: 'Reward expired', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Reward not found or not manageable by the caller', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Reward is not pending', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/reward-instances/{id}/redemption`]: {
        post: {
          tags: ['Rewards'],
          summary: 'Mark a revealed voucher as redeemed at the venue stall',
          description: 'Staff-tracked redemption: first redemption wins; repeat attempts return 409 (VOUCHER_ALREADY_REDEEMED). A voucher past its validity window returns 410 (VOUCHER_EXPIRED).',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{instanceId}}' } },
          ],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    note: { type: 'string', maxLength: 500, example: 'Redeemed at café counter' },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Voucher redeemed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            404: { description: 'Reward not found or not manageable by the caller', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'Voucher not redeemable or already redeemed', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            410: { description: 'Voucher validity period has passed (VOUCHER_EXPIRED)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/reward-mechanisms`]: {
        get: {
          tags: ['Rewards'],
          summary: 'List a venue\'s reward mechanisms (active and inactive)',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
          ],
          responses: {
            200: { description: 'The venue\'s reward mechanisms', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            403: { description: 'Missing edit_pricing permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
        post: {
          tags: ['Rewards'],
          summary: 'Create a reward mechanism for a venue',
          description: 'Prize probabilities must sum to exactly 1.0 — validated server-side on save.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RewardMechanismInput' },
                example: { name: 'Scratch card', type: 'scratch_card', config: { prizes: [{ id: 'p1', type: 'no_prize', label: 'Try again', probability: 1 }] } },
              },
            },
          },
          responses: {
            201: { description: 'Reward mechanism created', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Invalid prize configuration (e.g. probabilities do not sum to 1.0)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            403: { description: 'Missing edit_pricing permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/reward-mechanisms/{id}`]: {
        patch: {
          tags: ['Rewards'],
          summary: 'Edit a reward mechanism (name, config, active state, validity window)',
          description: 'Requires edit_pricing and the observed updated_at. Stale edits return 409. Config edits affect only future issuances — existing instances retain their config snapshot.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{mechanismId}}' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                example: { expected_updated_at: '{{mechanismUpdatedAt}}', is_active: false },
                schema: {
                  type: 'object', additionalProperties: false,
                  required: ['expected_updated_at'], minProperties: 2,
                  properties: {
                    expected_updated_at: { type: 'string', format: 'date-time', example: '{{mechanismUpdatedAt}}' },
                    name: { type: 'string', maxLength: 255 },
                    instance_expiry_days: { type: 'integer', minimum: 1, maximum: 365 },
                    is_active: { type: 'boolean' },
                    valid_from: { type: 'string', format: 'date-time', nullable: true },
                    valid_until: { type: 'string', format: 'date-time', nullable: true },
                    config: { $ref: '#/components/schemas/RewardMechanismConfig' },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Reward mechanism updated', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiSuccess' } } } },
            400: { description: 'Invalid prize configuration', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            409: { description: 'STALE_ADMIN_EDIT' },
            404: { description: 'Mechanism not found or not manageable by the caller', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/notification-settings`]: {
        get: {
          tags: ['Notifications'],
          summary: 'Get venue notification settings',
          description: 'Returns the venue reminders + review-request toggles. Defaults to both off when no row exists yet.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
          ],
          responses: {
            200: { description: 'Notification settings', content: { 'application/json': { schema: { allOf: [{ $ref: '#/components/schemas/ApiSuccess' }, { type: 'object', properties: { data: { $ref: '#/components/schemas/NotificationSettings' } } }] } } } },
            403: { description: 'Missing manage_venues permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
        patch: {
          tags: ['Notifications'],
          summary: 'Update venue notification settings',
          description: 'Upserts the venue reminders + review-request toggles. At least one toggle must be provided. Delivery stays dry-run until Meta WhatsApp is configured (NOTIFICATIONS_TRANSPORT_MODE=live).',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object', additionalProperties: false, minProperties: 1,
                  properties: {
                    reminders_enabled: { type: 'boolean', example: true },
                    review_requests_enabled: { type: 'boolean', example: false },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: 'Notification settings updated', content: { 'application/json': { schema: { allOf: [{ $ref: '#/components/schemas/ApiSuccess' }, { type: 'object', properties: { data: { $ref: '#/components/schemas/NotificationSettings' } } }] } } } },
            400: { description: 'No toggle provided or invalid payload', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
            403: { description: 'Missing manage_venues permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/admin/venues/{venueId}/notifications`]: {
        get: {
          tags: ['Notifications'],
          summary: 'Paginated notification dispatch log for a venue',
          description: 'Filters dispatch activity by status and type. Summary counts cover all notifications at the venue.',
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid', example: '{{venueId}}' } },
            { name: 'status', in: 'query', required: false, example: 'failed', schema: { type: 'string', enum: ['scheduled', 'sending', 'sent', 'failed', 'cancelled', 'skipped'] } },
            { name: 'type', in: 'query', required: false, example: 'review_request', schema: { type: 'string', enum: ['reminder_t24', 'reminder_t2h', 'review_request', 'wallet_credit_issued'] } },
            { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ],
          responses: {
            200: { description: 'Notification dispatch log with status summary', content: { 'application/json': { schema: {
              type: 'object', required: ['success', 'message', 'data', 'meta'],
              properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { type: 'array', items: { $ref: '#/components/schemas/NotificationLogRow' } }, meta: { type: 'object', properties: { pagination: { $ref: '#/components/schemas/Pagination' }, summary: { type: 'object', additionalProperties: { type: 'integer' } } } } },
            } } } },
            403: { description: 'Missing manage_bookings permission for the venue', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } },
          },
        },
      },
      [`/docs/openapi.json`]: {
        get: {
          tags: ['Documentation'],
          summary: 'OpenAPI JSON specification',
          responses: {
            200: {
              description: 'OpenAPI specification document',
            },
          },
        },
      },
      [`/docs`]: {
        get: {
          tags: ['Documentation'],
          summary: 'Swagger UI',
          responses: {
            200: {
              description: 'Interactive API documentation page',
            },
          },
        },
      },
    },
  };
};
