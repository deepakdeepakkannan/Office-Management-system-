import "./load-env";
import { pool } from "@workspace/db";
import { formatResourceId } from "./lib/resource-id";

type EmployeeRow = {
  id: number;
  resource_id: string;
};

type ForeignKeyRow = {
  constraint_name: string;
  table_name: string;
  update_action: string;
};

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.some((arg) => arg !== "--apply" && arg !== "--dry-run") || new Set(args).size !== args.length) {
  throw new Error("Usage: resequence-resource-ids.ts [--dry-run | --apply]");
}

const applyChanges = args.includes("--apply");
if (applyChanges && args.includes("--dry-run")) {
  throw new Error("Choose either --dry-run or --apply.");
}

async function resequenceResourceIds() {
  const client = await pool.connect();
  let inTransaction = false;

  try {
    await client.query(applyChanges ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    inTransaction = true;

    if (applyChanges) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('staff:employee-create', 0))");
      await client.query("LOCK TABLE employee_resource_id_sequences IN ACCESS EXCLUSIVE MODE");
      await client.query("LOCK TABLE employees IN ACCESS EXCLUSIVE MODE");
    }

    const foreignKeys = await client.query<ForeignKeyRow>(
      `SELECT c.conname AS constraint_name,
              c.conrelid::regclass::text AS table_name,
              c.confupdtype AS update_action
       FROM pg_constraint c
       JOIN pg_attribute referenced_column
         ON referenced_column.attrelid = c.confrelid
        AND referenced_column.attname = 'resource_id'
       WHERE c.contype = 'f'
         AND c.confrelid = 'employees'::regclass
         AND referenced_column.attnum = ANY(c.confkey)
       ORDER BY c.conrelid::regclass::text, c.conname`,
    );
    const nonCascadingForeignKeys = foreignKeys.rows.filter((row) => row.update_action !== "c");
    if (nonCascadingForeignKeys.length > 0) {
      const affectedConstraints = nonCascadingForeignKeys
        .map((row) => `${row.table_name}.${row.constraint_name}`)
        .join(", ");
      throw new Error(`Cannot safely resequence while foreign keys lack ON UPDATE CASCADE: ${affectedConstraints}`);
    }

    const employeeResult = await client.query<EmployeeRow>(
      "SELECT id, resource_id FROM employees ORDER BY id",
    );
    const plan = employeeResult.rows.map((employee, index) => ({
      id: employee.id,
      from: employee.resource_id,
      to: formatResourceId(BigInt(index + 1)),
    }));

    if (!applyChanges) {
      const counter = await client.query<{ last_sequence: string }>(
        "SELECT last_sequence FROM employee_resource_id_sequences WHERE id = 1",
      );
      await client.query("ROLLBACK");
      inTransaction = false;
      console.log(JSON.stringify({
        mode: "dry-run",
        resources: plan,
        currentSequence: counter.rows[0]?.last_sequence ?? null,
        resultingSequence: plan.length,
        nextResourceId: formatResourceId(BigInt(plan.length + 1)),
        cascadingForeignKeys: foreignKeys.rows.map(({ table_name, constraint_name }) => ({
          table: table_name,
          constraint: constraint_name,
        })),
      }, null, 2));
      return;
    }

    await client.query("ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_resource_id_format_chk");
    await client.query(
      "UPDATE employees SET resource_id = 'RESOURCE-ID-RESEQUENCE-' || id",
    );

    for (const employee of plan) {
      await client.query(
        "UPDATE employees SET resource_id = $1 WHERE id = $2",
        [employee.to, employee.id],
      );
    }

    await client.query(
      `ALTER TABLE employees ADD CONSTRAINT employees_resource_id_format_chk
       CHECK (resource_id ~ '^RES-[0-9]{3,}$')`,
    );
    await client.query(
      `INSERT INTO employee_resource_id_sequences (id, last_sequence)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET
         last_sequence = EXCLUDED.last_sequence,
         updated_at = NOW()`,
      [plan.length],
    );

    const verification = await client.query<EmployeeRow>(
      "SELECT id, resource_id FROM employees ORDER BY id",
    );
    if (
      verification.rows.length !== plan.length ||
      verification.rows.some((employee, index) => employee.resource_id !== formatResourceId(BigInt(index + 1)))
    ) {
      throw new Error("Resource ID resequencing verification failed.");
    }

    const verifiedCounter = await client.query<{ last_sequence: string }>(
      "SELECT last_sequence FROM employee_resource_id_sequences WHERE id = 1",
    );
    if (verifiedCounter.rows[0]?.last_sequence !== String(plan.length)) {
      throw new Error("Resource ID sequence counter verification failed.");
    }

    await client.query("COMMIT");
    inTransaction = false;
    console.log(JSON.stringify({
      mode: "applied",
      updatedResources: plan.length,
      lastSequence: plan.length,
      nextResourceId: formatResourceId(BigInt(plan.length + 1)),
    }, null, 2));
  } catch (error) {
    if (inTransaction) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

resequenceResourceIds().catch((error: unknown) => {
  console.error("Resource ID resequencing failed:", error);
  process.exitCode = 1;
});
