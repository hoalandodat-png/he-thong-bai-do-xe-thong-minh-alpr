import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;

  private getPool(): Pool {
    if (!this.pool) {
      const connectionString =
        process.env.DATABASE_URL ||
        'postgresql://alpr_user:alpr_secret_password@localhost:5432/alpr_db';
      this.pool = new Pool({
        connectionString,
        max: 20,
        idleTimeoutMillis: 30_000,
      });
      this.pool.on('error', (err) => {
        this.logger.error(`Unexpected PostgreSQL pool error: ${err.message}`);
      });
    }
    return this.pool;
  }

  async query<T extends QueryResultRow = any>(
    sql: string,
    params: any[] = [],
  ): Promise<QueryResult<T>> {
    return this.getPool().query<T>(sql, params);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}
