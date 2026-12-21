import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const buses = pgTable('buses', {
  id: uuid().defaultRandom().primaryKey(), no_polisi: text().notNull(),
  fleet_no: text(), hull_no: text(), operator: text(), bus_type: text(),
  route: text(), media_bus: text(), color: text(), body_maker: text(),
});
export const audit = pgTable('bus_audit', {
  actor_id: uuid().notNull(), bus_id: uuid().notNull(), action: text().notNull(), changes: jsonb().notNull(),
});
export const pool = new Pool({connectionString: process.env.DATABASE_URL});
export const db = drizzle(pool);

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fimo.migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)');
    for (const version of ['0001_bus','0002_booking_operator','0003_pricing','0004_booking','0005_booking_files','0006_booking_income','0007_notifications','0008_spm','0009_nota','0010_claim','0011_platform','0012_auth','0013_booking_slots','0014_branding_installments','0015_branding_app','0016_branding_app_areas','0017_permission_defaults','0018_custom_read_defaults','0019_nota_daily','0020_operasional','0021_staff_theme','0022_cms','0023_cms_seed','0024_tema_aurora','0025_spm_workflow']) {
      const found = await client.query('SELECT 1 FROM schema_migrations WHERE version=$1', [version]);
      if (found.rowCount) continue;
      await client.query(await readFile('db/migrations/' + version + '.sql', 'utf8'));
      await client.query('INSERT INTO schema_migrations VALUES ($1)', [version]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
