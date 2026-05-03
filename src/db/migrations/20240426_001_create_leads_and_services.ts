import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("service_types", (t) => {
    t.string("key").primary();
    t.string("label").notNullable();
    t.timestamp("created_at").defaultTo(knex.fn.now()).notNullable();
  });

  await knex("service_types").insert([
    { key: "delivery", label: "Delivery" },
    { key: "pick-up", label: "Pick-up" },
    { key: "payment", label: "Payment" },
  ]);

  await knex.schema.createTable("leads", (t) => {
    t.increments("id").primary();
    t.string("name").notNullable();
    t.string("email").notNullable().unique();
    t.string("mobile").notNullable();
    t.string("postcode").notNullable();
    t.timestamp("created_at").defaultTo(knex.fn.now()).notNullable();
    t.timestamp("updated_at").defaultTo(knex.fn.now()).notNullable();
  });

  await knex.schema.createTable("lead_services", (t) => {
    t.increments("id").primary();
    t.integer("lead_id").unsigned().notNullable();
    t.string("service_type_key").notNullable();

    t.foreign("lead_id").references("leads.id").onDelete("CASCADE");
    t.foreign("service_type_key")
      .references("service_types.key")
      .onDelete("CASCADE");

    t.unique(["lead_id", "service_type_key"]);
    t.timestamp("created_at").defaultTo(knex.fn.now()).notNullable();
  });

  await knex.schema.raw(
    "CREATE INDEX idx_leads_created_at ON leads (created_at DESC)"
  );
  await knex.schema.raw(
    "CREATE INDEX idx_lead_services_service_type ON lead_services (service_type_key)"
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("lead_services");
  await knex.schema.dropTableIfExists("leads");
  await knex.schema.dropTableIfExists("service_types");
}
