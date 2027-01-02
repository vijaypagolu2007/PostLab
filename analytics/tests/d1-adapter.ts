import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export interface D1ResultLike<T = unknown> {
  results: T[];
  success: boolean;
  meta: {
    changes: number;
    last_row_id: number;
    duration: number;
  };
}

const migrationPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'migrations',
  '0001_analytics.sql',
);

export const MIGRATION_SQL = readFileSync(migrationPath, 'utf8');

function normaliseRow(row: Record<string, unknown>): Record<string, unknown> {
  return { ...row };
}

export class TestStatement {
  constructor(
    private readonly owner: TestD1,
    readonly sql: string,
    private readonly values: unknown[] = [],
  ) {}

  bind(...values: unknown[]): TestStatement {
    return new TestStatement(this.owner, this.sql, values);
  }

  async all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>> {
    return this.execute<T>();
  }

  async run(): Promise<D1ResultLike<never>> {
    return this.execute<never>();
  }

  async first<T = unknown>(columnName?: string): Promise<T | null> {
    const result = await this.all<Record<string, unknown>>();
    const row = result.results[0];
    if (!row) return null;
    return (columnName ? row[columnName] : row) as T;
  }

  execute<T = Record<string, unknown>>(): D1ResultLike<T> {
    const trimmed = this.sql.trimStart().toUpperCase();
    const returnsRows =
      trimmed.startsWith('SELECT') ||
      trimmed.startsWith('WITH') ||
      trimmed.startsWith('PRAGMA') ||
      /\bRETURNING\b/i.test(this.sql);
    if (returnsRows) {
      if (!this.owner.inBatch && this.owner.nextQueryError) {
        const error = this.owner.nextQueryError;
        this.owner.nextQueryError = null;
        throw error;
      }
      const statement = this.owner.sqlite.prepare(this.sql);
      const rows = statement.all(...(this.values as SQLInputValue[]));
      return {
        results: rows.map((row) => normaliseRow(row as Record<string, unknown>) as T),
        success: true,
        meta: { changes: 0, last_row_id: 0, duration: 0 },
      };
    }
    const statement = this.owner.sqlite.prepare(this.sql);
    const info = statement.run(...(this.values as SQLInputValue[]));
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
        duration: 0,
      },
    };
  }
}

export class TestD1 {
  readonly sqlite: DatabaseSync;
  nextBatchError: Error | null = null;
  nextQueryError: Error | null = null;
  inBatch = false;
  batchCount = 0;
  lastSql: string[] = [];

  constructor(applyMigration = true) {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    if (applyMigration) this.sqlite.exec(MIGRATION_SQL);
  }

  prepare(sql: string): TestStatement {
    return new TestStatement(this, sql);
  }

  async batch(statements: TestStatement[]): Promise<D1ResultLike[]> {
    this.batchCount += 1;
    if (this.nextBatchError) {
      const error = this.nextBatchError;
      this.nextBatchError = null;
      throw error;
    }
    this.lastSql = statements.map((statement) => statement.sql);
    this.sqlite.exec('BEGIN IMMEDIATE');
    this.inBatch = true;
    try {
      const results = statements.map((statement) => statement.execute());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // Preserve the original failure.
      }
      throw error;
    } finally {
      this.inBatch = false;
    }
  }

  query<T = Record<string, unknown>>(sql: string, ...values: unknown[]): T[] {
    const statement = this.sqlite.prepare(sql);
    return statement
      .all(...(values as SQLInputValue[]))
      .map((row) => normaliseRow(row as Record<string, unknown>) as T);
  }

  run(sql: string, ...values: unknown[]): { changes: number; last_row_id: number } {
    const statement = this.sqlite.prepare(sql);
    const info = statement.run(...(values as SQLInputValue[]));
    return { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) };
  }

  close(): void {
    this.sqlite.close();
  }
}
