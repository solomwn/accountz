"use server";

// Income Sources report. Report only: reads income and expense transactions,
// and stores which source pays for an expense in its own tables. It never
// changes accounts, balances or transactions.

import { revalidatePath } from "next/cache";
import { pool } from "../../db";

export interface IncomeSource {
  id: string;
  name: string;
  matchText: string;
  color: string;
  /** Income matched in the selected period */
  received: number;
  /** Expenses assigned in the selected period */
  spent: number;
  /** Received minus spent over all time */
  leftAllTime: number;
}

export interface SourceAllocation {
  sourceId: string;
  amount: number;
}

export interface AllocatableExpense {
  id: string;
  date: string;
  description: string;
  category: string;
  accountName: string | null;
  amount: number;
  allocations: SourceAllocation[];
}

export interface IncomeSourcesData {
  ready: boolean;
  sources: IncomeSource[];
  expenses: AllocatableExpense[];
  expensesTruncated: boolean;
  months: string[];
}

const EXPENSE_LIMIT = 500;

/** "YYYY-MM" or null for all time */
function normalizePeriod(period: string | null | undefined): string | null {
  return period && /^\d{4}-\d{2}$/.test(period) ? period : null;
}

async function tablesExist(): Promise<boolean> {
  const result = await pool.query(
    `SELECT to_regclass('public.income_sources') IS NOT NULL
        AND to_regclass('public.expense_allocations') IS NOT NULL AS ok`
  );
  return Boolean(result.rows[0]?.ok);
}

const INCOME_MATCH = `
  t.type = 'income'
  AND (
    strpos(lower(t.description), lower(s.match_text)) > 0
    OR strpos(lower(t.category), lower(s.match_text)) > 0
  )`;

export async function getIncomeSourcesData(
  rawPeriod?: string | null
): Promise<IncomeSourcesData> {
  if (!(await tablesExist())) {
    return { ready: false, sources: [], expenses: [], expensesTruncated: false, months: [] };
  }
  const period = normalizePeriod(rawPeriod);

  const sourcesResult = await pool.query(
    `SELECT
       s.id, s.name, s.match_text, s.color,
       COALESCE((SELECT SUM(t.amount) FROM transactions t
                 WHERE ${INCOME_MATCH}
                   AND ($1::text IS NULL OR to_char(t.date, 'YYYY-MM') = $1)), 0) AS received,
       COALESCE((SELECT SUM(a.amount) FROM expense_allocations a
                 JOIN transactions t ON t.id = a.transaction_id
                 WHERE a.source_id = s.id
                   AND ($1::text IS NULL OR to_char(t.date, 'YYYY-MM') = $1)), 0) AS spent,
       COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE ${INCOME_MATCH}), 0)
         - COALESCE((SELECT SUM(a.amount) FROM expense_allocations a
                     WHERE a.source_id = s.id), 0) AS left_all_time
     FROM income_sources s
     ORDER BY s.name`,
    [period]
  );

  const expensesResult = await pool.query(
    `SELECT
       t.id,
       to_char(t.date, 'YYYY-MM-DD') AS date,
       t.description,
       t.category,
       acc.name AS account_name,
       t.amount,
       COALESCE(
         (SELECT json_agg(json_build_object('sourceId', a.source_id, 'amount', a.amount))
          FROM expense_allocations a WHERE a.transaction_id = t.id),
         '[]'::json
       ) AS allocations
     FROM transactions t
     LEFT JOIN accounts acc ON acc.id = t.account_id
     WHERE t.type = 'expense'
       AND ($1::text IS NULL OR to_char(t.date, 'YYYY-MM') = $1)
     ORDER BY t.date DESC, t.description
     LIMIT ${EXPENSE_LIMIT + 1}`,
    [period]
  );

  const monthsResult = await pool.query(
    `SELECT DISTINCT to_char(date, 'YYYY-MM') AS month
     FROM transactions ORDER BY month DESC`
  );

  const expenseRows = expensesResult.rows.slice(0, EXPENSE_LIMIT);

  return {
    ready: true,
    sources: sourcesResult.rows.map((row) => ({
      id: row.id,
      name: row.name,
      matchText: row.match_text,
      color: row.color,
      received: parseFloat(row.received),
      spent: parseFloat(row.spent),
      leftAllTime: parseFloat(row.left_all_time),
    })),
    expenses: expenseRows.map((row) => ({
      id: row.id,
      date: row.date,
      description: row.description,
      category: row.category,
      accountName: row.account_name ?? null,
      amount: parseFloat(row.amount),
      allocations: (row.allocations as Array<{ sourceId: string; amount: string | number }>).map(
        (a) => ({ sourceId: a.sourceId, amount: Number(a.amount) })
      ),
    })),
    expensesTruncated: expensesResult.rows.length > EXPENSE_LIMIT,
    months: monthsResult.rows.map((row) => row.month as string),
  };
}

function revalidate() {
  revalidatePath("/income-sources");
}

export interface IncomeSourceInput {
  name: string;
  matchText: string;
  color: string;
}

function cleanSourceInput(input: IncomeSourceInput): IncomeSourceInput {
  const name = input.name.trim();
  const matchText = input.matchText.trim() || name;
  if (!name) throw new Error("Please enter a name.");
  return { name, matchText, color: input.color || "#268ddd" };
}

export async function createIncomeSource(input: IncomeSourceInput) {
  const data = cleanSourceInput(input);
  try {
    await pool.query(
      `INSERT INTO income_sources (name, match_text, color) VALUES ($1, $2, $3)`,
      [data.name, data.matchText, data.color]
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error(`A source named "${data.name}" already exists.`);
    }
    throw error;
  }
  revalidate();
}

export async function updateIncomeSource(id: string, input: IncomeSourceInput) {
  const data = cleanSourceInput(input);
  try {
    await pool.query(
      `UPDATE income_sources SET name = $1, match_text = $2, color = $3 WHERE id = $4`,
      [data.name, data.matchText, data.color, id]
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error(`A source named "${data.name}" already exists.`);
    }
    throw error;
  }
  revalidate();
}

/** Deletes the source and its expense assignments (transactions are untouched). */
export async function deleteIncomeSource(id: string) {
  await pool.query(`DELETE FROM income_sources WHERE id = $1`, [id]);
  revalidate();
}

/**
 * Replace how an expense is assigned. Amounts must add up to the expense
 * amount. An empty list removes the assignment.
 */
export async function setExpenseAllocation(
  transactionId: string,
  allocations: SourceAllocation[]
) {
  const parts = allocations
    .map((a) => ({ sourceId: a.sourceId, amount: Math.round(Number(a.amount) * 100) / 100 }))
    .filter((a) => a.amount !== 0);

  if (parts.some((a) => !Number.isFinite(a.amount) || a.amount < 0)) {
    throw new Error("Amounts must be positive numbers.");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tx = await client.query(
      `SELECT amount FROM transactions WHERE id = $1 AND type = 'expense'`,
      [transactionId]
    );
    if (tx.rowCount === 0) throw new Error("Expense not found.");

    if (parts.length > 0) {
      const total = parseFloat(tx.rows[0].amount);
      const sum = parts.reduce((acc, a) => acc + a.amount, 0);
      if (Math.abs(sum - total) > 0.005) {
        throw new Error(
          `The amounts add up to ${sum.toFixed(2)}, but the expense is ${total.toFixed(2)}.`
        );
      }
    }

    await client.query(`DELETE FROM expense_allocations WHERE transaction_id = $1`, [
      transactionId,
    ]);
    for (const part of parts) {
      await client.query(
        `INSERT INTO expense_allocations (transaction_id, source_id, amount) VALUES ($1, $2, $3)`,
        [transactionId, part.sourceId, part.amount]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  revalidate();
}
