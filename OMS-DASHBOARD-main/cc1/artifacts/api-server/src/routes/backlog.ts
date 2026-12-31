import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middlewares/auth";
import {
  formatBacklogStoryNumber,
  STORY_TYPE_PREFIX,
  STORY_TYPES,
  type StoryType,
} from "../lib/backlog-story-number";

const router: IRouter = Router();
const VALID_PRIORITIES = new Set(["Critical", "High", "Medium", "Low"]);
const STORY_STATUSES = ["To Do", "In Progress", "Review", "Testing", "Done Story", "Blocked Story"] as const;
const ADMIN_ROLES = ["SUPER_ADMIN", "ADMIN"] as const;

type DbRow = Record<string, unknown>;
type StoryStatus = typeof STORY_STATUSES[number];
type DbClient = NonNullable<Parameters<Parameters<typeof pool.connect>[0]>[1]>;

function asString(value: unknown, fallback = "") {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function positiveInteger(value: unknown) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : null;
}

function validDate(value: unknown) {
  const date = asString(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? null : date;
}

function isStoryNumberConflict(error: unknown) {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && "constraint" in error
    && error.code === "23505"
    && error.constraint === "backlog_stories_project_story_no_unique";
}

function parseStoryStatus(value: unknown): StoryStatus | null {
  const status = asString(value);
  return STORY_STATUSES.find(candidate => candidate === status) ?? null;
}

function parseStoryType(value: unknown): StoryType | null {
  const storyType = asString(value);
  return STORY_TYPES.find(candidate => candidate === storyType) ?? null;
}

function mapStory(row: DbRow) {
  return {
    id: String(row.id),
    storyNo: asString(row.story_no),
    title: asString(row.title),
    storyType: parseStoryType(row.story_type) ?? "Ticket",
    productId: row.product_id === null ? "" : String(row.product_id),
    productName: asString(row.product_name, "Product no longer available"),
    description: asString(row.description),
    priority: asString(row.priority),
    status: parseStoryStatus(row.status) ?? "To Do",
    deadline: row.deadline instanceof Date
      ? row.deadline.toISOString().slice(0, 10)
      : asString(row.deadline).slice(0, 10),
    storyPoints: Number(row.story_points),
    assigneeResourceId: asString(row.assignee_resource_id),
    assigneeName: asString(row.assignee_name, "Unassigned"),
    assigneeAvatarUrl: asString(row.assignee_avatar_url) || null,
    assigneeResourceIds: Array.isArray(row.assignee_resource_ids) ? row.assignee_resource_ids.map(String) : [],
    productLeadResourceId: asString(row.product_lead_resource_id),
    productLeadName: asString(row.product_lead_name, "Unassigned"),
    productLeadAvatarUrl: asString(row.product_lead_avatar_url) || null,
  };
}

function normalizeStoryInput(body: Record<string, unknown>) {
  const title = asString(body.title).trim();
  const storyType = parseStoryType(body.storyType);
  const productId = positiveInteger(body.productId);
  const description = asString(body.description).trim();
  const priority = asString(body.priority).trim();
  const deadline = validDate(body.deadline);
  const storyPoints = positiveInteger(body.storyPoints);
  const productLeadResourceId = asString(body.productLeadResourceId).trim();
  const assigneeResourceId = asString(body.assigneeResourceId).trim();
  const assigneeResourceIds = Array.isArray(body.assigneeResourceIds)
    ? [...new Set(body.assigneeResourceIds.map(String).map((id) => id.trim()).filter(Boolean))]
    : assigneeResourceId ? [assigneeResourceId] : [];
  const primaryAssigneeResourceId = assigneeResourceIds[0] ?? assigneeResourceId;

  if (title.length > 200) return { error: "Story title must be 200 characters or fewer." } as const;
  if (!storyType) return { error: "Select a valid story type." } as const;
  if (productId === null) return { error: "Select a valid product." } as const;
  if (!description) return { error: "Story description is required." } as const;
  if (!VALID_PRIORITIES.has(priority)) return { error: "Select a valid priority." } as const;
  if (!deadline) return { error: "Enter a valid deadline." } as const;
  if (storyPoints === null) return { error: "Story points must be a positive whole number." } as const;
  if (!productLeadResourceId) return { error: "Select a Product Lead from Resources." } as const;
  if (assigneeResourceIds.length === 0) return { error: "Add at least one active resource as assignee." } as const;

  return {
    value: {
      title, storyType, productId, description, priority, deadline, storyPoints,
      productLeadResourceId,
      assigneeResourceId: primaryAssigneeResourceId,
      assigneeResourceIds,
    },
  } as const;
}

function storyNumberPattern(storyType: StoryType, year: number) {
  return `^CCG${STORY_TYPE_PREFIX[storyType]}${year}([0-9]+)$`;
}

async function previewStoryNumber(storyType: StoryType) {
  const year = new Date().getUTCFullYear();
  const pattern = storyNumberPattern(storyType, year);
  const result = await pool.query<{ next_sequence: string }>(`
    SELECT GREATEST(
      COALESCE((
        SELECT last_sequence
        FROM backlog_story_number_sequences
        WHERE year = $1 AND story_type = $2
      ), 0),
      COALESCE((
        SELECT MAX(SUBSTRING(story_no FROM $3)::BIGINT)
        FROM backlog_stories
        WHERE story_type = $2 AND story_no ~ $3
      ), 0)
    ) + 1 AS next_sequence
  `, [year, storyType, pattern]);
  return formatBacklogStoryNumber(storyType, year, result.rows[0].next_sequence);
}

async function allocateStoryNumber(client: DbClient, storyType: StoryType) {
  const year = new Date().getUTCFullYear();
  const pattern = storyNumberPattern(storyType, year);
  const result = await client.query<{ last_sequence: string }>(`
    INSERT INTO backlog_story_number_sequences (year, story_type, last_sequence)
    VALUES ($1, $2, COALESCE((
      SELECT MAX(SUBSTRING(story_no FROM $3)::BIGINT)
      FROM backlog_stories
      WHERE story_type = $2 AND story_no ~ $3
    ), 0) + 1)
    ON CONFLICT (year, story_type) DO UPDATE SET
      last_sequence = GREATEST(
        backlog_story_number_sequences.last_sequence,
        COALESCE((
          SELECT MAX(SUBSTRING(story_no FROM $3)::BIGINT)
          FROM backlog_stories
          WHERE story_type = $2 AND story_no ~ $3
        ), 0)
      ) + 1,
      updated_at = NOW()
    RETURNING last_sequence
  `, [year, storyType, pattern]);
  return formatBacklogStoryNumber(storyType, year, result.rows[0].last_sequence);
}

async function runInTransaction<T>(operation: (client: DbClient) => Promise<T>) {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      releaseError = rollbackError instanceof Error ? rollbackError : new Error(asString(rollbackError));
      throw new Error(
        `Database transaction failed (${asString(error)}) and rollback failed (${asString(rollbackError)}).`,
      );
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function loadStory(id: number) {
  const result = await pool.query<DbRow>(`
    SELECT s.id, s.story_no, s.title, s.story_type, s.product_id, p.name AS product_name,
           s.description, s.priority, s.status, s.deadline,
           s.story_points, s.assignee_resource_id, u.full_name AS assignee_name,
           u.avatar_url AS assignee_avatar_url,
           COALESCE((SELECT array_agg(bsa.resource_id) FROM backlog_story_assignees bsa WHERE bsa.story_id = s.id), ARRAY[]::text[]) AS assignee_resource_ids,
           s.product_lead_resource_id, plu.full_name AS product_lead_name,
           plu.avatar_url AS product_lead_avatar_url
    FROM backlog_stories s
    LEFT JOIN projects p ON p.id = s.product_id
    LEFT JOIN employees e ON e.resource_id = s.assignee_resource_id
    LEFT JOIN users u ON u.user_id = e.user_id
    LEFT JOIN employees ple ON ple.resource_id = s.product_lead_resource_id
    LEFT JOIN users plu ON plu.user_id = ple.user_id
    WHERE s.id = $1
  `, [id]);
  return result.rows[0] ? mapStory(result.rows[0]) : null;
}

async function validateRelationships(
  productId: number,
  productLeadResourceId: string,
  assigneeResourceIds: string[],
) {
  const [product, productLead, resources] = await Promise.all([
    pool.query("SELECT id FROM projects WHERE id = $1", [productId]),
    pool.query(`
      SELECT e.resource_id
      FROM employees e
      JOIN users u ON u.user_id = e.user_id
      WHERE e.resource_id = $1
        AND e.status = 'Active'
        AND u.status = 'Active'
        AND u.role IN ('EMPLOYEE'::user_role, 'RESOURCE'::user_role)
    `, [productLeadResourceId]),
    pool.query(`
      SELECT DISTINCT e.resource_id
      FROM employees e
      JOIN users u ON u.user_id = e.user_id
      WHERE e.resource_id = ANY($1::text[])
        AND e.status = 'Active'
        AND u.status = 'Active'
        AND u.role IN ('EMPLOYEE'::user_role, 'RESOURCE'::user_role)
    `, [assigneeResourceIds]),
  ]);
  return {
    productExists: product.rows.length > 0,
    productLeadValid: productLead.rows.length === 1,
    assigneesValid: resources.rows.length === assigneeResourceIds.length,
  };
}

router.get("/backlog/options", requireAuth, async (req, res): Promise<void> => {
  try {
    const isAdmin = req.authUser!.role === "SUPER_ADMIN" || req.authUser!.role === "ADMIN";
    const products = await pool.query<DbRow>(`
      SELECT p.id, p.name, p.product_lead_user_id,
             plu.full_name AS product_lead_name
      FROM projects p
      LEFT JOIN users plu ON plu.user_id = p.product_lead_user_id
      ${isAdmin ? "" : "JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1"}
      ORDER BY p.name, p.id
    `, isAdmin ? [] : [req.authUser!.userId]);
    const resources = await pool.query<DbRow>(`
      SELECT e.resource_id, u.full_name
      FROM employees e
      JOIN users u ON u.user_id = e.user_id
      WHERE e.status = 'Active'
        AND u.status = 'Active'
        AND u.role IN ('EMPLOYEE'::user_role, 'RESOURCE'::user_role)
      ORDER BY u.full_name, e.resource_id
    `);

    const productTeams = await Promise.all(products.rows.map(async (row) => {
      const projectId = positiveInteger(row.id);
      const members = await pool.query<DbRow>(`
        SELECT e.resource_id, u.full_name
        FROM project_members pm
        JOIN users u ON u.user_id = pm.user_id
        JOIN employees e ON e.user_id = pm.user_id
        WHERE pm.project_id = $1
          AND e.status = 'Active'
          AND u.status = 'Active'
          AND u.role IN ('EMPLOYEE'::user_role, 'RESOURCE'::user_role)
        ORDER BY u.full_name, e.resource_id
      `, [projectId]);
      return {
        id: String(row.id),
        name: asString(row.name),
        productLeadName: asString(row.product_lead_name, "Unassigned"),
        productLeadUserId: asString(row.product_lead_user_id),
        teamMembers: members.rows.map((member) => ({
          id: asString(member.resource_id),
          name: asString(member.full_name),
        })),
      };
    }));

    res.json({
      products: productTeams,
      resources: resources.rows.map((row) => ({
        id: asString(row.resource_id),
        name: asString(row.full_name),
      })),
    });
  } catch (error) {
    req.log?.error({ err: error }, "Backlog options lookup failed");
    res.status(503).json({ error: "Unable to load products and resources." });
  }
});

router.get("/backlog/next-story-number", requireAuth, requireRole([...ADMIN_ROLES]), async (req, res): Promise<void> => {
  const storyType = parseStoryType(req.query.storyType);
  if (!storyType) {
    res.status(400).json({ error: "Select a valid story type." });
    return;
  }
  try {
    const storyNo = await previewStoryNumber(storyType);
    res.json({ storyNo });
  } catch (error) {
    req.log?.error({ err: error }, "Backlog story number generation failed");
    res.status(503).json({ error: "Unable to generate a story number." });
  }
});

router.get("/backlog", requireAuth, async (req, res): Promise<void> => {
  try {
    const result = await pool.query<DbRow>(`
      SELECT s.id, s.story_no, s.title, s.story_type, s.product_id, p.name AS product_name,
             s.description, s.priority, s.status, s.deadline,
             s.story_points, s.assignee_resource_id, u.full_name AS assignee_name,
             u.avatar_url AS assignee_avatar_url,
             COALESCE((SELECT array_agg(bsa.resource_id) FROM backlog_story_assignees bsa WHERE bsa.story_id = s.id), ARRAY[]::text[]) AS assignee_resource_ids,
             s.product_lead_resource_id, plu.full_name AS product_lead_name,
             plu.avatar_url AS product_lead_avatar_url
      FROM backlog_stories s
      LEFT JOIN projects p ON p.id = s.product_id
      LEFT JOIN employees e ON e.resource_id = s.assignee_resource_id
      LEFT JOIN users u ON u.user_id = e.user_id
      LEFT JOIN employees ple ON ple.resource_id = s.product_lead_resource_id
      LEFT JOIN users plu ON plu.user_id = ple.user_id
      ORDER BY s.id DESC
    `);
    res.json({ stories: result.rows.map(mapStory) });
  } catch (error) {
    req.log?.error({ err: error }, "Backlog story lookup failed");
    res.status(503).json({ error: "Unable to load backlog stories." });
  }
});

router.post("/backlog", requireAuth, requireRole([...ADMIN_ROLES]), async (req, res): Promise<void> => {
  const input = normalizeStoryInput(req.body ?? {});
  if ("error" in input) {
    res.status(400).json({ error: input.error });
    return;
  }

  try {
    const relationships = await validateRelationships(
      input.value.productId,
      input.value.productLeadResourceId,
      input.value.assigneeResourceIds,
    );
    if (!relationships.productExists) {
      res.status(400).json({ error: "The selected product does not exist." });
      return;
    }
    if (!relationships.productLeadValid) {
      res.status(400).json({ error: "Select an active Product Lead from Resources." });
      return;
    }
    if (!relationships.assigneesValid) {
      res.status(400).json({ error: "Assignees must be active resources." });
      return;
    }

    const storyId = await runInTransaction(async client => {
      const storyNo = await allocateStoryNumber(client, input.value.storyType);
      const result = await client.query<{ id: number }>(`
        INSERT INTO backlog_stories (
          story_no, title, story_type, product_id, description, priority, deadline, story_points,
          assignee_resource_id, product_lead_resource_id, created_by, updated_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
        RETURNING id
      `, [
        storyNo,
        input.value.title,
        input.value.storyType,
        input.value.productId,
        input.value.description,
        input.value.priority,
        input.value.deadline,
        input.value.storyPoints,
        input.value.assigneeResourceId,
        input.value.productLeadResourceId,
        req.authUser!.userId,
      ]);
      if (!result.rows[0]) throw new Error("Backlog story insert returned no row.");
      const storyId = result.rows[0].id;
      for (const resourceId of input.value.assigneeResourceIds) {
        await client.query(`
          INSERT INTO backlog_story_assignees (story_id, resource_id)
          VALUES ($1, $2)
          ON CONFLICT (story_id, resource_id) DO NOTHING
        `, [storyId, resourceId]);
      }
      return result.rows[0].id;
    });
    const story = await loadStory(storyId);
    if (!story) throw new Error("Created backlog story could not be reloaded.");
    res.status(201).json({ story });
  } catch (error) {
    if (isStoryNumberConflict(error)) {
      res.status(409).json({ error: "That story number is already in use." });
      return;
    }
    req.log?.error({ err: error }, "Backlog story creation failed");
    res.status(503).json({ error: "Unable to save the backlog story." });
  }
});

router.put("/backlog/:id", requireAuth, requireRole([...ADMIN_ROLES]), async (req, res): Promise<void> => {
  const id = positiveInteger(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "A valid story number is required." });
    return;
  }
  const input = normalizeStoryInput(req.body ?? {});
  if ("error" in input) {
    res.status(400).json({ error: input.error });
    return;
  }

  try {
    const relationships = await validateRelationships(
      input.value.productId,
      input.value.productLeadResourceId,
      input.value.assigneeResourceIds,
    );
    if (!relationships.productExists) {
      res.status(400).json({ error: "The selected product does not exist." });
      return;
    }
    if (!relationships.productLeadValid) {
      res.status(400).json({ error: "Select an active Product Lead from Resources." });
      return;
    }
    if (!relationships.assigneesValid) {
      res.status(400).json({ error: "Assignees must be active resources." });
      return;
    }

    const updatedStoryId = await runInTransaction(async client => {
      const currentResult = await client.query<DbRow>(`
        SELECT story_no, story_type, product_id
        FROM backlog_stories
        WHERE id = $1
        FOR UPDATE
      `, [id]);
      const current = currentResult.rows[0];
      if (!current) return null;

      let storyNo = asString(current.story_no);
      if (parseStoryType(current.story_type) !== input.value.storyType) {
        storyNo = await allocateStoryNumber(client, input.value.storyType);
      }

      const result = await client.query<{ id: number }>(`
        UPDATE backlog_stories
        SET story_no = $2, title = $3, story_type = $4, product_id = $5, description = $6, priority = $7,
            deadline = $8, story_points = $9, assignee_resource_id = $10, product_lead_resource_id = $11,
            updated_by = $12, updated_at = NOW()
        WHERE id = $1
        RETURNING id
      `, [
        id,
        storyNo,
        input.value.title,
        input.value.storyType,
        input.value.productId,
        input.value.description,
        input.value.priority,
        input.value.deadline,
        input.value.storyPoints,
        input.value.assigneeResourceId,
        input.value.productLeadResourceId,
        req.authUser!.userId,
      ]);
      if (!result.rows[0]) throw new Error("Updated backlog story could not be reloaded.");
      await client.query("DELETE FROM backlog_story_assignees WHERE story_id = $1", [id]);
      for (const resourceId of input.value.assigneeResourceIds) {
        await client.query(`
          INSERT INTO backlog_story_assignees (story_id, resource_id)
          VALUES ($1, $2)
          ON CONFLICT (story_id, resource_id) DO NOTHING
        `, [id, resourceId]);
      }
      return result.rows[0].id;
    });
    if (updatedStoryId === null) {
      res.status(404).json({ error: "Backlog story not found." });
      return;
    }
    const story = await loadStory(updatedStoryId);
    if (!story) throw new Error("Updated backlog story could not be reloaded.");
    res.json({ story });
  } catch (error) {
    if (isStoryNumberConflict(error)) {
      res.status(409).json({ error: "That story number is already in use." });
      return;
    }
    req.log?.error({ err: error }, "Backlog story update failed");
    res.status(503).json({ error: "Unable to update the backlog story." });
  }
});

router.patch("/backlog/:id/status", requireAuth, requireRole([...ADMIN_ROLES]), async (req, res): Promise<void> => {
  const id = positiveInteger(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "A valid story number is required." });
    return;
  }
  const status = parseStoryStatus(req.body?.status);
  if (!status) {
    res.status(400).json({ error: "Select a valid story status." });
    return;
  }

  try {
    const result = await pool.query<{ id: number; status: StoryStatus }>(
      "UPDATE backlog_stories SET status = $2, updated_by = $3, updated_at = NOW() WHERE id = $1 RETURNING id, status",
      [id, status, req.authUser!.userId],
    );
    if (!result.rows[0]) {
      res.status(404).json({ error: "Backlog story not found." });
      return;
    }
    res.json({ id: String(result.rows[0].id), status: result.rows[0].status });
  } catch (error) {
    req.log?.error({ err: error }, "Backlog story status update failed");
    res.status(503).json({ error: "Unable to update the story status." });
  }
});

router.delete("/backlog/:id", requireAuth, requireRole([...ADMIN_ROLES]), async (req, res): Promise<void> => {
  const id = positiveInteger(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "A valid story number is required." });
    return;
  }
  try {
    const result = await pool.query("DELETE FROM backlog_stories WHERE id = $1", [id]);
    if (!result.rowCount) {
      res.status(404).json({ error: "Backlog story not found." });
      return;
    }
    res.status(204).end();
  } catch (error) {
    req.log?.error({ err: error }, "Backlog story deletion failed");
    res.status(503).json({ error: "Unable to delete the backlog story." });
  }
});

export default router;
