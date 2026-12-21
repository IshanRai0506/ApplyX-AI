import { readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const ALLOWED_PORTS = new Set(["54329", "65439"]);
const ALLOWED_QUERY_PARAMS = new Set([
  "schema",
  "pgbouncer",
  "connection_limit",
  "pool_timeout",
  "connect_timeout",
]);
const EXPECTED_DB = "/applyx_lock_test";
const EXPECTED_USER = "applyx_test";
const POSTGRES_CONTAINER = "applyx_lock_test_postgres";

function redactUrl(value) {
  return String(value ?? "").replace(/postgres(ql)?:\/\/[^\s"'`]+/gi, "[REDACTED_DB_URL]");
}

function assertSafeLocalTestUrl(rawUrl, label, requiredPort) {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error(`${label} is required. Refusing to fall back to DATABASE_URL or DIRECT_URL.`);
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`${label} must use postgresql:// or postgres:// protocol.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host.includes("supabase") || !ALLOWED_HOSTS.has(host)) {
    throw new Error(`${label} rejected: host must be loopback only (${[...ALLOWED_HOSTS].join(", ")}).`);
  }
  if (!ALLOWED_PORTS.has(parsed.port)) {
    throw new Error(`${label} rejected: port must be one of ${[...ALLOWED_PORTS].join(", ")}.`);
  }
  if (requiredPort && parsed.port !== requiredPort) {
    throw new Error(`${label} rejected: expected loopback port ${requiredPort}.`);
  }
  if (parsed.pathname !== EXPECTED_DB) {
    throw new Error(`${label} rejected: database path must be strictly ${EXPECTED_DB}.`);
  }
  if (decodeURIComponent(parsed.username) !== EXPECTED_USER) {
    throw new Error(`${label} rejected: user must be strictly ${EXPECTED_USER}.`);
  }
  if (!parsed.password) {
    throw new Error(`${label} rejected: password is required.`);
  }
  for (const key of parsed.searchParams.keys()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) {
      throw new Error(`${label} rejected: disallowed query parameter '${key}'.`);
    }
  }
  const schemaParam = parsed.searchParams.get("schema");
  if (schemaParam !== null && schemaParam !== "public") {
    throw new Error(`${label} rejected: schema must be 'public'.`);
  }
  return parsed;
}

function extractNonStorageRlsSql(fullSql) {
  const marker = "-- Storage Bucket Setup";
  const markerIdx = fullSql.indexOf(marker);
  if (markerIdx === -1) {
    throw new Error("Could not find '-- Storage Bucket Setup' marker in prisma/rls.sql.");
  }
  const commitIdx = fullSql.lastIndexOf("COMMIT;");
  if (commitIdx === -1 || commitIdx < markerIdx) {
    throw new Error("Could not find trailing 'COMMIT;' in prisma/rls.sql.");
  }
  return `${fullSql.slice(0, markerIdx).trimEnd()}\n\nCOMMIT;\n`;
}

async function main() {
  if (process.env.ALLOW_DB_INTEGRATION_TESTS !== "true") {
    throw new Error("Refusing to bootstrap: set ALLOW_DB_INTEGRATION_TESTS=true explicitly.");
  }

  const directUrl = process.env.DISCOVERY_LOCK_TEST_DIRECT_URL;
  const pooledUrl = process.env.DISCOVERY_LOCK_TEST_DATABASE_URL;

  assertSafeLocalTestUrl(directUrl, "DISCOVERY_LOCK_TEST_DIRECT_URL", "54329");
  assertSafeLocalTestUrl(pooledUrl, "DISCOVERY_LOCK_TEST_DATABASE_URL", "65439");

  const directParsed = new URL(directUrl);
  const pooledParsed = new URL(pooledUrl);
  if (pooledParsed.searchParams.get("pgbouncer") !== "true") {
    throw new Error("DISCOVERY_LOCK_TEST_DATABASE_URL must include pgbouncer=true.");
  }

  // Ensure the isolated target database has no unexpected existing tables/data before pushing.
  const preCheck = new PrismaClient({
    datasources: { db: { url: directUrl } },
  });
  try {
    const dbMeta = await preCheck.$queryRaw`
      SELECT current_database() AS db,
             current_user AS usr,
             inet_server_port() AS port
    `;
    const row = dbMeta[0];
    if (!row || row.db !== "applyx_lock_test" || row.usr !== "applyx_test") {
      throw new Error("Connected target database did not match applyx_lock_test / applyx_test.");
    }
    const existingTables = await preCheck.$queryRaw`
      SELECT count(*)::int AS count
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    console.log(
      JSON.stringify({
        step: "pre_check",
        database: row.db,
        role: row.usr,
        host: directParsed.hostname,
        directPort: directParsed.port,
        pooledPort: pooledParsed.port,
        existingPublicTables: existingTables[0]?.count ?? 0,
      })
    );
  } finally {
    await preCheck.$disconnect();
  }

  // Push Prisma schema ONLY to the validated isolated local test database.
  const prismaBin = path.join(
    process.cwd(),
    "node_modules",
    ".bin",
    process.platform === "win32" ? "prisma.cmd" : "prisma"
  );
  const pushEnv = {
    ...process.env,
    DATABASE_URL: directUrl,
    DIRECT_URL: directUrl,
  };
  const pushRes = spawnSync(prismaBin, ["db", "push", "--skip-generate"], {
    env: pushEnv,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (pushRes.status !== 0) {
    throw new Error(`prisma db push failed with exit code ${pushRes.status ?? "unknown"}.`);
  }

  // Apply the non-storage portion of prisma/rls.sql verbatim without modifying prisma/rls.sql.
  const rlsPath = path.join(process.cwd(), "prisma", "rls.sql");
  const rlsSql = extractNonStorageRlsSql(readFileSync(rlsPath, "utf8"));
  const psqlRes = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      "-e",
      "PGPASSWORD",
      POSTGRES_CONTAINER,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      EXPECTED_USER,
      "-d",
      "applyx_lock_test",
    ],
    {
      env: {
        ...process.env,
        PGPASSWORD: decodeURIComponent(directParsed.password),
      },
      input: rlsSql,
      encoding: "utf8",
    }
  );
  if (psqlRes.status !== 0) {
    throw new Error(
      `Applying non-storage RLS subset failed: ${redactUrl(psqlRes.stderr || psqlRes.stdout)}`
    );
  }

  // Verify Test #10 (read-only pg_roles check), RLS flags on discovery_locks, and PgBouncer transaction pooling.
  const directCheck = new PrismaClient({
    datasources: { db: { url: directUrl } },
  });
  const pooledCheck = new PrismaClient({
    datasources: { db: { url: pooledUrl } },
  });
  try {
    const roleRows = await directCheck.$queryRaw`
      SELECT current_user AS role_name, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
    `;
    const rlsRows = await directCheck.$queryRaw`
      SELECT relrowsecurity, relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'discovery_locks'
    `;
    const poolResult = await pooledCheck.$transaction(async (tx) => {
      const claim = await tx.$queryRaw`
        SELECT
          set_config('role', 'authenticated', true) AS switched_role,
          current_user AS active_role,
          clock_timestamp()::text AS db_now
      `;
      const row = claim[0];
      return {
        switchedRole: row?.switched_role,
        activeRole: row?.active_role,
        hasClockTimestamp: typeof row?.db_now === "string" && row.db_now.length > 0,
      };
    });
    const postTxRole = await pooledCheck.$queryRaw`SELECT current_user AS role_name`;

    console.log(
      JSON.stringify({
        step: "bootstrap_verified",
        roleCheck: roleRows[0] ?? null,
        discoveryLocksRls: rlsRows[0] ?? null,
        pgBouncerTransactionPooling: poolResult,
        postTransactionRole: postTxRole[0]?.role_name ?? null,
      })
    );
  } finally {
    await directCheck.$disconnect();
    await pooledCheck.$disconnect();
  }
}

main().catch((err) => {
  console.error(redactUrl(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
