import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("lead_service_history", (t) => {
    t.increments("id").primary();
    t.integer("lead_id").unsigned().notNullable();
    t.string("service_type_key").notNullable();
    t.enu("action", ["added", "removed"]).notNullable();
    t.timestamp("created_at").defaultTo(knex.fn.now()).notNullable();

    t.foreign("lead_id").references("leads.id").onDelete("CASCADE");
    t.foreign("service_type_key")
      .references("service_types.key")
      .onDelete("CASCADE");

    t.index(["lead_id", "created_at"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("lead_service_history");
}
