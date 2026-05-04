import knexLib, { Knex } from "knex";

let db: Knex;

export async function getTestDb(): Promise<Knex> {
  if (db) return db;

  const connectionUrl =
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgresql://brighte:brighte@localhost:5432/brighte_eats";

  db = knexLib({
    client: "pg",
    connection: connectionUrl,
    pool: { min: 1, max: 5 },
  });

  return db;
}

export async function runMigrations(db: Knex): Promise<void> {
  await db.migrate.latest({
    directory: `${__dirname}/../../src/db/migrations`,
  });
}

export async function cleanDatabase(db: Knex): Promise<void> {
  await db("lead_service_history").del();
  await db("lead_services").del();
  await db("leads").del();
}

export async function destroyTestDb(): Promise<void> {
  if (db) {
    await db.destroy();
  }
}
