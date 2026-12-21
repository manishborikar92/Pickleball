-- Consolidated current schema, verified against the previous migration chain.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

-- CreateEnum
CREATE TYPE "CourtEnvironment" AS ENUM ('indoor', 'outdoor');

-- CreateEnum
CREATE TYPE "CourtStatus" AS ENUM ('active', 'maintenance', 'offline');

-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('pending_activation', 'active', 'suspended', 'locked', 'withdrawn');

-- CreateEnum
CREATE TYPE "AuthSessionStatus" AS ENUM ('active', 'revoked', 'expired');

-- CreateEnum
CREATE TYPE "AuthMethod" AS ENUM ('customer_otp', 'admin_password');

-- CreateEnum
CREATE TYPE "AdminTokenPurpose" AS ENUM ('invitation', 'password_reset');

-- CreateEnum
CREATE TYPE "AdminEmailStatus" AS ENUM ('pending', 'accepted', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('customer_login');

-- CreateEnum
CREATE TYPE "ScheduleExceptionType" AS ENUM ('closed', 'modified_hours', 'blocked');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('flat', 'percentage');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('pending_payment', 'confirmed', 'expired', 'cancelled', 'walk_in', 'admin_block', 'completed');

-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('online', 'walk_in', 'admin_block');

-- CreateEnum
CREATE TYPE "PaymentGateway" AS ENUM ('razorpay', 'wallet', 'cash');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('order_pending', 'initiated', 'success', 'failed');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('queued', 'pending', 'processed', 'failed');

-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('credit_issued', 'credit_redeemed');

-- CreateEnum
CREATE TYPE "RewardMechanismType" AS ENUM ('scratch_card');

-- CreateEnum
CREATE TYPE "RewardTriggerEvent" AS ENUM ('booking_confirmed');

-- CreateEnum
CREATE TYPE "RewardInstanceStatus" AS ENUM ('pending', 'revealed', 'expired');

-- CreateEnum
CREATE TYPE "PrizeType" AS ENUM ('no_prize', 'voucher');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('reminder_t24', 'reminder_t2h', 'review_request', 'wallet_credit_issued');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('scheduled', 'sending', 'sent', 'failed', 'cancelled', 'skipped');

-- CreateTable
CREATE TABLE "venues" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "address" TEXT NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "timezone" VARCHAR(50) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "rollover_time" TIME NOT NULL,
    "advance_booking_days" SMALLINT NOT NULL DEFAULT 7,
    "phone" VARCHAR(20),
    "secondary_phone" VARCHAR(20),
    "email" VARCHAR(255),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "surface_type" VARCHAR(50),
    "environment" "CourtEnvironment" NOT NULL,
    "description" TEXT,
    "cover_image_url" VARCHAR(500),
    "status" "CourtStatus" NOT NULL DEFAULT 'active',
    "display_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "courts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone" VARCHAR(20),
    "name" VARCHAR(255),
    "is_phone_verified" BOOLEAN NOT NULL DEFAULT false,
    "onboarding_completed_at" TIMESTAMPTZ(6),
    "wallet_credits" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(50) NOT NULL,
    "description" TEXT,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(100) NOT NULL,
    "description" TEXT,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "venue_user_roles" (
    "user_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" UUID,

    CONSTRAINT "venue_user_roles_pkey" PRIMARY KEY ("user_id","venue_id")
);

-- CreateTable
CREATE TABLE "admin_credentials" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT,
    "status" "AdminStatus" NOT NULL DEFAULT 'pending_activation',
    "failed_login_attempts" SMALLINT NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "force_password_change" BOOLEAN NOT NULL DEFAULT false,
    "last_login_at" TIMESTAMPTZ(6),
    "last_login_ip" INET,
    "password_changed_at" TIMESTAMPTZ(6),
    "email_changed_at" TIMESTAMPTZ,
    "invitation_revoked_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "admin_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_lifecycle_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "credential_id" UUID NOT NULL,
    "purpose" "AdminTokenPurpose" NOT NULL,
    "issued_by" UUID,
    "digest" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "admin_lifecycle_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_auth_emails" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token_id" UUID,
    "dedupe_key" VARCHAR(100),
    "payload" TEXT,
    "status" "AdminEmailStatus" NOT NULL DEFAULT 'pending',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "lease_until" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_auth_emails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone" VARCHAR(20) NOT NULL,
    "purpose" "OtpPurpose" NOT NULL DEFAULT 'customer_login',
    "otp_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "attempt_count" SMALLINT NOT NULL DEFAULT 0,
    "ip_address" INET,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "status" "AuthSessionStatus" NOT NULL DEFAULT 'active',
    "auth_method" "AuthMethod" NOT NULL DEFAULT 'customer_otp',
    "ip_address" INET,
    "user_agent" TEXT,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoke_reason" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "parent_token_id" UUID,
    "replaced_by_token_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "court_id" UUID NOT NULL,
    "day_of_week" INTEGER[] NOT NULL,
    "open_time" TIME NOT NULL,
    "close_time" TIME NOT NULL,
    "slot_duration_mins" SMALLINT NOT NULL DEFAULT 60,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_exceptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "court_id" UUID,
    "exception_date" DATE NOT NULL,
    "exception_type" "ScheduleExceptionType" NOT NULL,
    "open_time" TIME,
    "close_time" TIME,
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "court_id" UUID,
    "name" VARCHAR(255) NOT NULL,
    "rule" JSONB NOT NULL,
    "priority" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "base_prices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "court_id" UUID NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "base_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID,
    "code" VARCHAR(50) NOT NULL,
    "discount_type" "DiscountType" NOT NULL,
    "discount_value" DECIMAL(10,2) NOT NULL,
    "max_uses_total" INTEGER,
    "max_uses_per_phone" SMALLINT NOT NULL DEFAULT 1,
    "valid_from" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_usages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "coupon_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_by" UUID,
    "request_key" UUID,
    "request_fingerprint" CHAR(64),
    "slot_date" DATE NOT NULL,
    "session_start_time" TIME NOT NULL,
    "session_end_time" TIME NOT NULL,
    "session_duration_mins" SMALLINT NOT NULL,
    "court_count" SMALLINT NOT NULL,
    "slot_unit_count" SMALLINT NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'pending_payment',
    "booking_type" "BookingType" NOT NULL DEFAULT 'online',
    "base_amount" DECIMAL(10,2) NOT NULL,
    "discount_amount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(10,2) NOT NULL,
    "credits_applied" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "coupon_id" UUID,
    "coupon_rejection_code" VARCHAR(32),
    "expires_at" TIMESTAMPTZ(6),
    "waiver_accepted" BOOLEAN NOT NULL DEFAULT false,
    "waiver_accepted_at" TIMESTAMPTZ(6),
    "waiver_ip_address" INET,
    "access_pin" CHAR(4),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_slots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "court_id" UUID NOT NULL,
    "slot_date" DATE NOT NULL,
    "slot_start_time" TIME NOT NULL,
    "slot_end_time" TIME NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "gateway" "PaymentGateway" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "PaymentStatus" NOT NULL,
    "payment_mode" VARCHAR(30),
    "receipt" VARCHAR(40),
    "razorpay_order_id" VARCHAR(64),
    "razorpay_payment_id" VARCHAR(64),
    "razorpay_signature" CHAR(64),
    "last_failure_at" TIMESTAMPTZ(6),
    "captured_at" TIMESTAMPTZ(6),
    "applied_at" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6),
    "lease_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID NOT NULL,
    "razorpay_payment_id" VARCHAR(64) NOT NULL,
    "razorpay_refund_id" VARCHAR(64),
    "request_key" VARCHAR(64),
    "request_fingerprint" CHAR(64),
    "receipt" VARCHAR(40),
    "actor_id" UUID,
    "reason" VARCHAR(255) NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "next_attempt_at" TIMESTAMPTZ(6),
    "lease_until" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "razorpay_webhook_events" (
    "id" VARCHAR(100) NOT NULL,
    "event_type" VARCHAR(40) NOT NULL,
    "event" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6),
    "lease_until" TIMESTAMPTZ(6),
    "processed_at" TIMESTAMPTZ(6),
    "last_error_code" VARCHAR(64),
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "razorpay_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "booking_id" UUID,
    "type" "WalletTransactionType" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "balance_after" DECIMAL(10,2) NOT NULL,
    "reason" TEXT,
    "issuance_venue_id" UUID,
    "issued_by" UUID,
    "request_key" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "rating" SMALLINT NOT NULL,
    "comment" TEXT,
    "photo_url" VARCHAR(500),
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_mechanisms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "type" "RewardMechanismType" NOT NULL,
    "trigger_event" "RewardTriggerEvent" NOT NULL DEFAULT 'booking_confirmed',
    "config" JSONB NOT NULL,
    "instance_expiry_days" SMALLINT NOT NULL DEFAULT 7,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "reward_mechanisms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_instances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "mechanism_id" UUID NOT NULL,
    "mechanism_type" "RewardMechanismType" NOT NULL,
    "user_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "status" "RewardInstanceStatus" NOT NULL DEFAULT 'pending',
    "config_snapshot" JSONB NOT NULL,
    "outcome" JSONB NOT NULL,
    "prize_type" "PrizeType" NOT NULL,
    "revealed_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "voucher_code" VARCHAR(20),
    "voucher_valid_until" TIMESTAMPTZ(6),
    "redeemed_at" TIMESTAMPTZ(6),
    "redemption_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reward_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "venue_id" UUID NOT NULL,
    "reminders_enabled" BOOLEAN NOT NULL DEFAULT false,
    "review_requests_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID,
    "wallet_transaction_id" UUID,
    "venue_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "scheduled_for" TIMESTAMPTZ(6) NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'scheduled',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "next_retry_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "provider" VARCHAR(20),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "subject_user_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "resource_id" UUID,
    "request_id" TEXT,
    "metadata" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_change_challenges" (
    "user_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "old_phone" VARCHAR(20) NOT NULL,
    "new_phone" VARCHAR(20) NOT NULL,
    "otp_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "phone_change_challenges_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "venues_slug_key" ON "venues"("slug");

-- CreateIndex
CREATE INDEX "venues_is_active_idx" ON "venues"("is_active");

-- CreateIndex
CREATE INDEX "courts_venue_id_status_display_order_idx" ON "courts"("venue_id", "status", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_name_idx" ON "users"("name");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "venue_user_roles_venue_id_role_id_idx" ON "venue_user_roles"("venue_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_credentials_user_id_key" ON "admin_credentials"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_credentials_email_key" ON "admin_credentials"("email");

-- CreateIndex
CREATE INDEX "admin_credentials_status_idx" ON "admin_credentials"("status");

-- CreateIndex
ALTER TABLE "admin_lifecycle_tokens" ADD CONSTRAINT "admin_lifecycle_tokens_digest_key" UNIQUE ("digest");

-- CreateIndex
CREATE INDEX "admin_lifecycle_tokens_credential_id_purpose_idx" ON "admin_lifecycle_tokens"("credential_id", "purpose");

-- CreateIndex
CREATE INDEX "admin_lifecycle_tokens_issued_by_created_at_idx" ON "admin_lifecycle_tokens"("issued_by", "created_at");

-- CreateIndex
CREATE INDEX "admin_lifecycle_tokens_expires_at_idx" ON "admin_lifecycle_tokens"("expires_at");

-- CreateIndex
ALTER TABLE "admin_auth_emails" ADD CONSTRAINT "admin_auth_emails_token_id_key" UNIQUE ("token_id");

-- CreateIndex
ALTER TABLE "admin_auth_emails" ADD CONSTRAINT "admin_auth_emails_dedupe_key_key" UNIQUE ("dedupe_key");

-- CreateIndex
CREATE INDEX "admin_auth_emails_status_next_attempt_at_idx" ON "admin_auth_emails"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "admin_auth_emails_created_at_idx" ON "admin_auth_emails"("created_at");

-- CreateIndex
CREATE INDEX "otp_requests_phone_created_at_idx" ON "otp_requests"("phone", "created_at");

-- CreateIndex
CREATE INDEX "otp_requests_expires_at_idx" ON "otp_requests"("expires_at");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_status_idx" ON "auth_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_session_id_revoked_at_idx" ON "refresh_tokens"("session_id", "revoked_at");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_created_at_idx" ON "refresh_tokens"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "schedules_venue_id_court_id_is_active_idx" ON "schedules"("venue_id", "court_id", "is_active");

-- CreateIndex
CREATE INDEX "schedule_exceptions_venue_id_exception_date_idx" ON "schedule_exceptions"("venue_id", "exception_date");

-- CreateIndex
CREATE INDEX "schedule_exceptions_court_id_exception_date_idx" ON "schedule_exceptions"("court_id", "exception_date");

-- CreateIndex
CREATE INDEX "pricing_rules_venue_id_is_active_priority_idx" ON "pricing_rules"("venue_id", "is_active", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "base_prices_court_id_key" ON "base_prices"("court_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_venue_id_is_active_idx" ON "coupons"("venue_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_usages_booking_id_key" ON "coupon_usages"("booking_id");

-- CreateIndex
CREATE INDEX "coupon_usages_coupon_id_phone_idx" ON "coupon_usages"("coupon_id", "phone");

-- CreateIndex
CREATE INDEX "bookings_status_expires_at_idx" ON "bookings"("status", "expires_at");

-- CreateIndex
CREATE INDEX "bookings_user_id_status_idx" ON "bookings"("user_id", "status");

-- CreateIndex
CREATE INDEX "bookings_venue_id_slot_date_idx" ON "bookings"("venue_id", "slot_date");

-- CreateIndex
CREATE INDEX "bookings_customer_venue_history_idx" ON "bookings"("venue_id", "user_id", "slot_date" DESC, "session_start_time" DESC, "id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_admin_request_key" ON "bookings"("venue_id", "created_by", "request_key");

-- CreateIndex
CREATE INDEX "booking_slots_booking_id_idx" ON "booking_slots"("booking_id");

-- CreateIndex
CREATE INDEX "booking_slots_court_id_slot_date_idx" ON "booking_slots"("court_id", "slot_date");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_key" ON "payments"("receipt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_order_id_key" ON "payments"("razorpay_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_payment_id_key" ON "payments"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "payments_booking_id_idx" ON "payments"("booking_id");

-- CreateIndex
CREATE INDEX "payments_status_idx" ON "payments"("status");

-- CreateIndex
CREATE INDEX "payments_next_attempt_at_idx" ON "payments"("next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_razorpay_refund_id_key" ON "refunds"("razorpay_refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_request_key_key" ON "refunds"("request_key");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_receipt_key" ON "refunds"("receipt");

-- CreateIndex
CREATE INDEX "refunds_payment_id_status_idx" ON "refunds"("payment_id", "status");

-- CreateIndex
CREATE INDEX "refunds_next_attempt_at_idx" ON "refunds"("next_attempt_at");

-- CreateIndex
CREATE INDEX "razorpay_webhook_events_next_attempt_at_idx" ON "razorpay_webhook_events"("next_attempt_at");

-- CreateIndex
CREATE INDEX "wallet_transactions_user_id_created_at_idx" ON "wallet_transactions"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_manual_request_key" ON "wallet_transactions"("issuance_venue_id", "issued_by", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_key" ON "reviews"("booking_id");

-- CreateIndex
CREATE INDEX "reviews_venue_id_is_published_created_at_idx" ON "reviews"("venue_id", "is_published", "created_at");

-- CreateIndex
CREATE INDEX "reward_mechanisms_venue_id_is_active_trigger_event_idx" ON "reward_mechanisms"("venue_id", "is_active", "trigger_event");

-- CreateIndex
CREATE UNIQUE INDEX "reward_instances_voucher_code_key" ON "reward_instances"("voucher_code");

-- CreateIndex
CREATE INDEX "reward_instances_user_id_status_idx" ON "reward_instances"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reward_instances_booking_id_mechanism_id_key" ON "reward_instances"("booking_id", "mechanism_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_settings_venue_id_key" ON "notification_settings"("venue_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_wallet_transaction_id_key" ON "notifications"("wallet_transaction_id");

-- CreateIndex
CREATE INDEX "notifications_status_scheduled_for_idx" ON "notifications"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "notifications_venue_id_created_at_idx" ON "notifications"("venue_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_booking_id_idx" ON "notifications"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_booking_id_type_key" ON "notifications"("booking_id", "type");

-- CreateIndex
CREATE INDEX "admin_audit_events_venue_id_created_at_idx" ON "admin_audit_events"("venue_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_events_subject_user_id_created_at_idx" ON "admin_audit_events"("subject_user_id", "created_at");

-- CreateIndex
ALTER TABLE "phone_change_challenges" ADD CONSTRAINT "phone_change_challenges_id_key" UNIQUE ("id");

-- CreateIndex
CREATE INDEX "phone_change_challenges_expires_at_idx" ON "phone_change_challenges"("expires_at");

-- AddForeignKey
ALTER TABLE "courts" ADD CONSTRAINT "courts_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_user_roles" ADD CONSTRAINT "venue_user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_user_roles" ADD CONSTRAINT "venue_user_roles_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_user_roles" ADD CONSTRAINT "venue_user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_user_roles" ADD CONSTRAINT "venue_user_roles_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_credentials" ADD CONSTRAINT "admin_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_credentials" ADD CONSTRAINT "admin_credentials_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_lifecycle_tokens" ADD CONSTRAINT "admin_lifecycle_tokens_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "admin_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_auth_emails" ADD CONSTRAINT "admin_auth_emails_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "admin_lifecycle_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_exceptions" ADD CONSTRAINT "schedule_exceptions_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_exceptions" ADD CONSTRAINT "schedule_exceptions_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_exceptions" ADD CONSTRAINT "schedule_exceptions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "base_prices" ADD CONSTRAINT "base_prices_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_usages" ADD CONSTRAINT "coupon_usages_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_usages" ADD CONSTRAINT "coupon_usages_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_usages" ADD CONSTRAINT "coupon_usages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_slots" ADD CONSTRAINT "booking_slots_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_slots" ADD CONSTRAINT "booking_slots_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_mechanisms" ADD CONSTRAINT "reward_mechanisms_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_instances" ADD CONSTRAINT "reward_instances_mechanism_id_fkey" FOREIGN KEY ("mechanism_id") REFERENCES "reward_mechanisms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_instances" ADD CONSTRAINT "reward_instances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_instances" ADD CONSTRAINT "reward_instances_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_wallet_transaction_id_fkey" FOREIGN KEY ("wallet_transaction_id") REFERENCES "wallet_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- SQL-only integrity constraints and partial indexes.
-- Domain check constraints.
ALTER TABLE "users"
  ADD CONSTRAINT "users_wallet_credits_non_negative"
  CHECK ("wallet_credits" >= 0);

ALTER TABLE "admin_credentials"
  ADD CONSTRAINT "admin_credentials_failed_attempts_non_negative"
  CHECK ("failed_login_attempts" >= 0);

ALTER TABLE "otp_requests"
  ADD CONSTRAINT "otp_requests_attempt_count_non_negative"
  CHECK ("attempt_count" >= 0);

ALTER TABLE "auth_sessions"
  ADD CONSTRAINT "auth_sessions_expire_after_creation"
  CHECK ("expires_at" > "created_at");

ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_expire_after_creation"
  CHECK ("expires_at" > "created_at");

ALTER TABLE "schedules"
  ADD CONSTRAINT "schedules_close_after_open"
  CHECK ("close_time" > "open_time");

ALTER TABLE "schedules"
  ADD CONSTRAINT "schedules_slot_duration_allowed"
  CHECK ("slot_duration_mins" IN (30, 60, 90, 120));

ALTER TABLE "schedule_exceptions"
  ADD CONSTRAINT "schedule_exceptions_modified_hours_complete"
  CHECK (
    "exception_type" <> 'modified_hours'
    OR ("open_time" IS NOT NULL AND "close_time" IS NOT NULL AND "close_time" > "open_time")
  );

ALTER TABLE "base_prices"
  ADD CONSTRAINT "base_prices_amount_non_negative"
  CHECK ("amount" >= 0);

ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_discount_value_non_negative"
  CHECK ("discount_value" >= 0);

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_amounts_non_negative"
  CHECK (
    "base_amount" >= 0
    AND "discount_amount" >= 0
    AND "tax_amount" >= 0
    AND "total_amount" >= 0
    AND "credits_applied" >= 0
  );

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_session_time_valid"
  CHECK ("session_end_time" > "session_start_time");

ALTER TABLE "booking_slots"
  ADD CONSTRAINT "booking_slots_time_valid"
  CHECK ("slot_end_time" > "slot_start_time");

ALTER TABLE "booking_slots"
  ADD CONSTRAINT "booking_slots_unit_price_non_negative"
  CHECK ("unit_price" >= 0);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_non_negative"
  CHECK ("amount" >= 0);

ALTER TABLE "wallet_transactions"
  ADD CONSTRAINT "wallet_transactions_amount_positive"
  CHECK ("amount" > 0);

ALTER TABLE "wallet_transactions"
  ADD CONSTRAINT "wallet_transactions_balance_non_negative"
  CHECK ("balance_after" >= 0);

ALTER TABLE "reviews"
  ADD CONSTRAINT "reviews_rating_range"
  CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "reward_mechanisms"
  ADD CONSTRAINT "reward_mechanisms_instance_expiry_positive"
  CHECK ("instance_expiry_days" > 0);

-- PostgreSQL-specific indexes Prisma cannot fully express.
CREATE UNIQUE INDEX "booking_slots_no_double_book"
ON "booking_slots" ("court_id", "slot_date", "slot_start_time")
WHERE "status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block');

CREATE INDEX "admin_credentials_pending_activation_idx"
ON "admin_credentials" ("created_at")
WHERE "status" = 'pending_activation' AND "deleted_at" IS NULL;


CREATE UNIQUE INDEX "active_refresh_tokens_session_idx"
ON "refresh_tokens" ("session_id")
WHERE "revoked_at" IS NULL;

-- A redemption can only exist for a revealed voucher that has a code.
ALTER TABLE "reward_instances"
  ADD CONSTRAINT "reward_instances_redemption_requires_voucher"
  CHECK ("redeemed_at" IS NULL OR "voucher_code" IS NOT NULL);

-- Sweep support: the reward-instance expiry sweeper repeatedly scans for
-- pending instances past their expiry. A partial index keeps that scan cheap
-- as revealed/expired rows accumulate.
CREATE INDEX "reward_instances_pending_expiry_idx"
ON "reward_instances" ("expires_at")
WHERE "status" = 'pending';
ALTER TABLE "booking_slots"
  ADD CONSTRAINT "booking_slots_no_overlap"
  EXCLUDE USING gist (
    "court_id" public.gist_uuid_ops WITH =,
    tsrange("slot_date" + "slot_start_time", "slot_date" + "slot_end_time", '[)') WITH &&
  )
  WHERE ("status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block'));
ALTER TABLE "payments" ADD CONSTRAINT "payments_gateway_fields_check" CHECK (
  ("gateway" = 'razorpay' AND "currency" = 'INR' AND "amount" >= 1 AND "receipt" IS NOT NULL
    AND ("status" NOT IN ('initiated', 'success') OR "razorpay_order_id" IS NOT NULL)
    AND ("status" <> 'success' OR ("razorpay_payment_id" IS NOT NULL AND "captured_at" IS NOT NULL)))
  OR
  ("gateway" <> 'razorpay' AND "status" = 'success' AND "receipt" IS NULL
    AND "razorpay_order_id" IS NULL AND "razorpay_payment_id" IS NULL AND "razorpay_signature" IS NULL)
);

CREATE UNIQUE INDEX "payments_one_razorpay_order_per_booking" ON "payments"("booking_id") WHERE "gateway" = 'razorpay';
-- Customer hold replays use a separate scope from the existing admin idempotency index.
CREATE UNIQUE INDEX "bookings_customer_request_key" ON "bookings"("user_id", "request_key")
  WHERE "booking_type" = 'online' AND "request_key" IS NOT NULL;

CREATE UNIQUE INDEX "refunds_one_active_request_per_capture"
  ON "refunds"("razorpay_payment_id") WHERE "receipt" IS NOT NULL AND "status" IN ('queued', 'pending');



ALTER TABLE admin_credentials ADD CONSTRAINT admin_credentials_normalized_email CHECK (email = lower(btrim(email)));
ALTER TABLE admin_lifecycle_tokens
  ADD CONSTRAINT admin_lifecycle_tokens_digest_check CHECK (digest ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT admin_lifecycle_tokens_check CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  ADD CONSTRAINT admin_lifecycle_tokens_check1 CHECK (expires_at > created_at AND expires_at <= created_at +
    CASE WHEN purpose = 'invitation' THEN interval '72 hours' ELSE interval '1 hour' END);
CREATE UNIQUE INDEX admin_lifecycle_tokens_one_open_idx
ON admin_lifecycle_tokens (credential_id, purpose) WHERE consumed_at IS NULL AND revoked_at IS NULL;
ALTER TABLE admin_auth_emails
  ADD CONSTRAINT admin_auth_emails_attempts_check CHECK (attempts >= 0),
  ADD CONSTRAINT admin_auth_emails_check CHECK ((status = 'pending') = (payload IS NOT NULL)),
  ADD CONSTRAINT admin_auth_emails_check1 CHECK ((lease_id IS NULL) = (lease_until IS NULL)),
  ADD CONSTRAINT admin_auth_emails_check2 CHECK (token_id IS NOT NULL OR dedupe_key IS NOT NULL);
ALTER TABLE refunds ADD CONSTRAINT refunds_amount_check CHECK (amount > 0),
  ADD CONSTRAINT refunds_processed_check CHECK (status <> 'processed' OR (razorpay_refund_id IS NOT NULL AND processed_at IS NOT NULL));
ALTER TABLE bookings ADD CONSTRAINT bookings_coupon_rejection_code_check CHECK (
  coupon_rejection_code IS NULL OR (status = 'expired' AND coupon_rejection_code IN ('COUPON_INVALID', 'COUPON_LIMIT_REACHED'))
);
ALTER TABLE wallet_transactions ADD CONSTRAINT wallet_manual_metadata CHECK (
  (issuance_venue_id IS NULL AND issued_by IS NULL AND request_key IS NULL)
  OR (issuance_venue_id IS NOT NULL AND issued_by IS NOT NULL AND request_key IS NOT NULL AND type = 'credit_issued')
);
ALTER TABLE notifications ADD CONSTRAINT notification_source CHECK (
  (booking_id IS NOT NULL AND wallet_transaction_id IS NULL) OR (booking_id IS NULL AND wallet_transaction_id IS NOT NULL)
);
ALTER TABLE phone_change_challenges
  ADD CONSTRAINT phone_change_challenges_attempts_check CHECK (attempts >= 0),
  ADD CONSTRAINT phone_change_challenges_check CHECK (expires_at > created_at);
