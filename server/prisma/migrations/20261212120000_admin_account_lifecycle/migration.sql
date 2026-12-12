BEGIN;

-- Review collisions and retire any out-of-band legacy token data before rollout.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM admin_credentials GROUP BY lower(btrim(email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Resolve normalized admin email collisions before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM admin_credentials
    WHERE activation_token_hash IS NOT NULL OR password_reset_token_hash IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Retire legacy admin lifecycle tokens before migration';
  END IF;
END $$;

UPDATE admin_credentials SET email = lower(btrim(email)) WHERE email <> lower(btrim(email));
ALTER TABLE admin_credentials
  ADD CONSTRAINT admin_credentials_normalized_email CHECK (email = lower(btrim(email))),
  DROP COLUMN activation_token_hash,
  DROP COLUMN activation_token_expires_at,
  DROP COLUMN password_reset_token_hash,
  DROP COLUMN password_reset_expires_at;

CREATE TYPE "AuthMethod" AS ENUM ('customer_otp', 'admin_password');
ALTER TABLE auth_sessions ADD COLUMN auth_method "AuthMethod" NOT NULL DEFAULT 'customer_otp';

-- Existing rows cannot distinguish OTP from password authentication.
WITH revoked AS (
  UPDATE auth_sessions AS session
  SET status = 'revoked', revoked_at = now(), updated_at = now(), revoke_reason = 'admin_auth_upgrade'
  WHERE status = 'active' AND (
    EXISTS (SELECT 1 FROM admin_credentials WHERE user_id = session.user_id)
    OR EXISTS (
      SELECT 1 FROM venue_user_roles AS assignment JOIN roles ON roles.id = assignment.role_id
      WHERE assignment.user_id = session.user_id AND roles.name <> 'customer'
    )
  )
  RETURNING id
)
UPDATE refresh_tokens SET revoked_at = now()
WHERE revoked_at IS NULL AND session_id IN (SELECT id FROM revoked);

CREATE TYPE "AdminTokenPurpose" AS ENUM ('invitation', 'password_reset');
CREATE TYPE "AdminEmailStatus" AS ENUM ('pending', 'accepted', 'failed', 'cancelled');

CREATE TABLE admin_lifecycle_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credential_id uuid NOT NULL REFERENCES admin_credentials(id) ON DELETE CASCADE ON UPDATE CASCADE,
  purpose "AdminTokenPurpose" NOT NULL,
  issued_by uuid,
  digest char(64) NOT NULL UNIQUE CHECK (digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  CHECK (expires_at > created_at AND expires_at <= created_at +
    CASE WHEN purpose = 'invitation' THEN interval '72 hours' ELSE interval '1 hour' END)
);
CREATE INDEX admin_lifecycle_tokens_credential_id_purpose_idx ON admin_lifecycle_tokens (credential_id, purpose);
CREATE INDEX admin_lifecycle_tokens_issued_by_created_at_idx ON admin_lifecycle_tokens (issued_by, created_at);
CREATE INDEX admin_lifecycle_tokens_expires_at_idx ON admin_lifecycle_tokens (expires_at);
CREATE UNIQUE INDEX admin_lifecycle_tokens_one_open_idx
ON admin_lifecycle_tokens (credential_id, purpose) WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE TABLE admin_auth_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_id uuid UNIQUE REFERENCES admin_lifecycle_tokens(id) ON DELETE CASCADE ON UPDATE CASCADE,
  dedupe_key varchar(100) UNIQUE,
  payload text,
  status "AdminEmailStatus" NOT NULL DEFAULT 'pending',
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'pending') = (payload IS NOT NULL)),
  CHECK ((lease_id IS NULL) = (lease_until IS NULL)),
  CHECK (token_id IS NOT NULL OR dedupe_key IS NOT NULL)
);
CREATE INDEX admin_auth_emails_status_next_attempt_at_idx ON admin_auth_emails (status, next_attempt_at);
CREATE INDEX admin_auth_emails_created_at_idx ON admin_auth_emails (created_at);

COMMIT;
