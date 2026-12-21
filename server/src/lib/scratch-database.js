import pg from 'pg';

// Database-backed tests run only with a separately supplied restricted login.
export function scratchDatabaseOptions() {
  let url;
  try {
    url = new URL(process.env.TEST_DATABASE_URL || '');
  } catch {
    throw new Error('TEST_DATABASE_URL must designate the restricted scratch login');
  }
  const schema = process.env.TEST_DATABASE_SCHEMA;
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1'].includes(url.hostname)
    || !['', '5432'].includes(url.port)
    || url.pathname !== '/pickleball_razorpay_dev'
    || !['pickleball_user', `pickleball_${schema}`].includes(url.username)
    || !/^cleanup_verify_[a-z0-9_]{1,40}$/.test(schema || '')
    || [...url.searchParams.keys()].some((param) => param !== 'sslmode')) {
    throw new Error('Tests require the restricted development scratch database connection and explicit scratch schema');
  }
  return { connectionString: url.href, options: `-c search_path=${schema}`, schema };
}

async function verifyConnection(client, schema, role) {
  const { rows: [scope] } = await client.query(`SELECT
    current_database() = 'pickleball_razorpay_dev' AS database_ok,
    current_schema() = $1 AND current_schemas(false) = ARRAY[$1]::name[] AS schema_ok,
    current_user = $2 AND session_user = current_user AS role_ok,
    EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = $1 AND n.nspowner = r.oid) AS owns_scratch,
    NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls) AS role_restricted,
    NOT has_database_privilege(current_database(), 'CREATE') AS no_database_create,
    NOT has_schema_privilege('public', 'CREATE') AS no_public_create,
    NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
      AND (pg_has_role(c.relowner, 'MEMBER') OR EXISTS (
        SELECT 1 FROM pg_roles member WHERE pg_has_role(member.oid, 'MEMBER')
          AND (has_table_privilege(member.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
            OR has_any_column_privilege(member.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
      ))) AS no_public_access,
    NOT EXISTS (SELECT 1 FROM pg_roles other WHERE other.oid <> r.oid
      AND pg_has_role(other.oid, 'MEMBER')
      AND (other.rolsuper OR other.rolcreaterole OR other.rolcreatedb OR other.rolbypassrls
        OR has_schema_privilege(other.oid, 'public', 'CREATE')
        OR has_database_privilege(other.oid, current_database(), 'CREATE')
        OR other.rolname IN ('pg_read_all_data', 'pg_write_all_data'))) AS no_privileged_membership
    FROM pg_roles r WHERE r.rolname = current_user`, [schema, role]);
  if (!scope || Object.values(scope).some((passed) => passed !== true)) {
    throw new Error('Scratch database isolation could not be verified');
  }
}

export class ScratchClient extends pg.Client {
  constructor(options) {
    const { schema, ...connection } = scratchDatabaseOptions();
    super({ ...options, ...connection });
    this.scratchSchema = schema;
    this.scratchRole = new URL(connection.connectionString).username;
  }

  connect(callback) {
    const connected = super.connect().then(async () => {
      try {
        await verifyConnection(this, this.scratchSchema, this.scratchRole);
      } catch (error) {
        await this.end();
        throw error;
      }
    });
    if (callback) {
      connected.then(() => callback(), callback);
      return undefined;
    }
    return connected;
  }
}
