import "./src/load-env";
import { initializeDatabase, pool } from "@workspace/db";

async function checkResourceQuery() {
  await initializeDatabase();
  try {
    const result = await pool.query(`
      SELECT e.employee_code, e.resource_id, e.user_id, e.designation, e.phone, e.bio, e.status,
             e.resigned_date, e.is_resigned, d.name AS department_name,
             u.full_name, u.email, u.role, u.avatar_url,
             COALESCE(p.monthly_salary, 0) AS monthly_salary
      FROM employees e
      JOIN users u ON u.user_id = e.user_id
      LEFT JOIN departments d ON d.id = e.department_id
      LEFT JOIN employee_salary_profiles p
        ON p.employee_id = e.employee_code AND p.employee_source = 'employees'
      ORDER BY e.employee_code
    `);
    console.log({ rowCount: result.rowCount });
  } finally {
    await pool.end();
  }
}

checkResourceQuery().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
