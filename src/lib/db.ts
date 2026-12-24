const databaseUrl = process.env.DATABASE_URL?.trim();
export interface Sql {
  <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(callback: (tx: Sql) => Promise<T>): Promise<T>;
}

const globalRef = globalThis as typeof globalThis & { __pgSqlPromise__?: Promise<Sql> };
const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;
const identity = (v: string) => v;

type Run = <T>(text: string, params: unknown[]) => Promise<T[]>;
type Transaction = <T>(callback: (tx: Sql) => Promise<T>) => Promise<T>;

/** Wrap a query runner in the tagged-template + `.query()` `Sql` surface. */
function toSql(run: Run, transaction: Transaction): Sql {
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    // Rebuild with $1, $2, … placeholders so values stay parameterized.
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run<T>(text, values);
  }) as unknown as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    run<T>(text, params);
  sql.transaction = transaction;
  return sql;
}

export function getSql(): Promise<Sql> {
  globalRef.__pgSqlPromise__ ??= (async () => {
    if (!databaseUrl) throw Error("PostgreSQL connection is not configured");
    // pooled endpoint. One pool per process; warm serverless instances reuse it.
    const { Pool, types } = await import("pg");
    types.setTypeParser(OID_INT8, Number);
    types.setTypeParser(OID_DATE, identity);
    types.setTypeParser(OID_INTERVAL, identity);
    const pool = new Pool({ connectionString: databaseUrl, allowExitOnIdle: true });
    return toSql(
      async <T>(text: string, params: unknown[]) => {
        const res = await pool.query(text, params);
        return res.rows as T[];
      },
      async <T>(callback: (tx: Sql) => Promise<T>) => {
        const client = await pool.connect();
        let began = false;
        try {
          await client.query("BEGIN");
          began = true;
          const txSql = toSql(
            async <R>(text: string, params: unknown[]) => {
              const res = await client.query(text, params);
              return res.rows as R[];
            },
            async <R>() => {
              throw new Error("Nested SQL transactions are not supported");
            },
          );
          const result = await callback(txSql);
          await client.query("COMMIT");
          began = false;
          return result;
        } catch (error) {
          if (began) {
            try {
              await client.query("ROLLBACK");
            } catch {
              // Preserve the original transaction error.
            }
          }
          throw error;
        } finally {
          client.release();
        }
      },
    );
  })().catch((err) => {
    globalRef.__pgSqlPromise__ = undefined;
    throw err;
  });
  return globalRef.__pgSqlPromise__;
}

export async function ensureDbReady() {
  await (await getSql()).query("select 1 from _migrations limit 1");
}
