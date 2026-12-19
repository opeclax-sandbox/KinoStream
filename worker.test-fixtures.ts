import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync, type SQLInputValue} from 'node:sqlite';
import type {TestContext} from 'node:test';

const migrationDir = new URL('./migrations/', import.meta.url);
export const migrations = readdirSync(migrationDir).filter((file) => file.endsWith('.sql')).sort()
  .map((file) => readFileSync(new URL(file, migrationDir), 'utf8'));

export function database(t: TestContext, {migrate = true} = {}) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  if (migrate) for (const sql of migrations) sqlite.exec(sql);
  function prepare(query: string) {
    const statement = sqlite.prepare(query);
    let args: SQLInputValue[] = [];
    // Node SQLite takes numbered parameters as named bindings.
    const execute = <T>(callback: (...values: SQLInputValue[]) => T): T =>
      callback(...args);
    const bindings = () => Object.fromEntries(args.map((value, i) => ['?' + (i + 1), value]));
    const numbered = /\?\d/.test(query);
    const allRows = () => numbered ? statement.all(bindings()) : execute((...values) => statement.all(...values));
    const run = () => numbered ? statement.run(bindings()) : execute((...values) => statement.run(...values));
    return {
      bind(...values: unknown[]) { args = values as SQLInputValue[]; return this; },
      async all<T>() { return {success: true, results: allRows() as T[]}; },
      async first<T>() { return (allRows()[0] ?? null) as T | null; },
      async run() { return {success: true, meta: {changes: Number(run().changes)}}; },
      executeBatch<T>() {
        if (/^SELECT/i.test(query)) return {success: true, results: allRows() as T[]};
        return {success: true, results: [] as T[], meta: {changes: Number(run().changes)}};
      },
    };
  }
  return {
    sqlite,
    prepare,
    async batch<T>(statements: ReturnType<typeof prepare>[]) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((statement) => statement.executeBatch<T>());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
