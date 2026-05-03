import knexLib from "knex";
import { config } from "../config";

export const db = knexLib({
  client: "pg",
  connection: config.databaseUrl,
  pool: { min: 2, max: 10 },
});
