import "./load-env";

import bcrypt from "bcryptjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeDatabase, pool, type UserRole } from "@workspace/db";

const INITIAL_ACCOUNTS: Array<{
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  passwordVariable: string;
}> = [
  {
    userId: "SUPERADMIN001",
    fullName: "System Super Administrator",
    email: "superadmin001@smartcp.local",
    role: "SUPER_ADMIN",
    passwordVariable: "INITIAL_SUPER_ADMIN_PASSWORD",
  },
  {
    userId: "ADMIN001",
    fullName: "Initial Admin",
    email: "admin001@smartcp.local",
    role: "ADMIN",
    passwordVariable: "INITIAL_ADMIN_PASSWORD",
  },
  {
    userId: "RESOURCE001",
    fullName: "Initial Resource",
    email: "resource001@smartcp.local",
    role: "RESOURCE",
    passwordVariable: "INITIAL_RESOURCE_PASSWORD",
  },
  {
    userId: "INTERN001",
    fullName: "Initial Intern",
    email: "intern001@smartcp.local",
    role: "INTERN",
    passwordVariable: "INITIAL_INTERN_PASSWORD",
  },
];

function getInitialPasswords(): Map<string, string> {
  const passwords = new Map<string, string>();

  for (const account of INITIAL_ACCOUNTS) {
    const password = process.env[account.passwordVariable];
    if (!password) {
      throw new Error(`${account.passwordVariable} must be set before seeding initial accounts.`);
    }
    if (Buffer.byteLength(password, "utf8") > 72) {
      throw new Error(`${account.passwordVariable} exceeds bcrypt's 72-byte password limit.`);
    }
    passwords.set(account.userId, password);
  }

  return passwords;
}

export async function seedInitialAccounts(): Promise<void> {
  const passwords = getInitialPasswords();
  await initializeDatabase();

  const client = await pool.connect();
  const createdAccounts: string[] = [];
  const skippedConflicts: string[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('bootstrap:initial-role-accounts', 0))");

    for (const account of INITIAL_ACCOUNTS) {
      const existing = await client.query<{ user_id: string; email: string; role: UserRole }>(
        `SELECT user_id, email, role
         FROM users
         WHERE upper(user_id) = upper($1) OR lower(email) = lower($2)`,
        [account.userId, account.email],
      );
      const accountById = existing.rows.find((row) => row.user_id.toUpperCase() === account.userId);

      if (accountById) {
        const hasConflict =
          accountById.user_id !== account.userId ||
          accountById.role !== account.role ||
          accountById.email.toLowerCase() !== account.email;
        if (!hasConflict) {
          continue;
        }
        if (account.role === "SUPER_ADMIN") {
          throw new Error(`Existing account ${account.userId} has a different role or email; no accounts were changed.`);
        }
        skippedConflicts.push(account.userId);
        continue;
      }

      if (existing.rows.length > 0) {
        if (account.role === "SUPER_ADMIN") {
          throw new Error(`The email for ${account.userId} is already assigned to another account; no accounts were changed.`);
        }
        skippedConflicts.push(account.userId);
        continue;
      }

      const passwordHash = await bcrypt.hash(passwords.get(account.userId)!, 12);
      const created = await client.query<{ user_id: string }>(
        `INSERT INTO users (user_id, password_hash, full_name, email, role, status)
         VALUES ($1, $2, $3, $4, $5::user_role, 'Active'::user_status)
         ON CONFLICT DO NOTHING
         RETURNING user_id`,
        [account.userId, passwordHash, account.fullName, account.email, account.role],
      );
      if (!created.rows[0]) {
        if (account.role === "SUPER_ADMIN") {
          throw new Error(`Could not create account ${account.userId}; no accounts were changed.`);
        }
        skippedConflicts.push(account.userId);
        continue;
      }

      createdAccounts.push(account.userId);
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'BOOTSTRAP_INITIAL_ROLE_ACCOUNT', 'user', $2, $3::jsonb)`,
        [
          INITIAL_ACCOUNTS[0].userId,
          account.userId,
          JSON.stringify({ role: account.role, email: account.email }),
        ],
      );
    }

    await client.query("COMMIT");
    console.log(`Created initial role accounts: ${createdAccounts.join(", ") || "none"}.`);
    if (skippedConflicts.length > 0) {
      console.warn(`Preserved conflicting existing accounts: ${skippedConflicts.join(", ")}.`);
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const isDirectExecution = path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  try {
    await seedInitialAccounts();
  } catch (error) {
    console.error("Initial role account bootstrap failed:", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
