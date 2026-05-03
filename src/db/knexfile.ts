import dotenv from "dotenv";
dotenv.config({ path: `${__dirname}/../../.env` });

const config = {
  client: "pg",
  connection:
    process.env.DATABASE_URL ??
    "postgresql://brighte:brighte@localhost:5432/brighte_eats",
  migrations: {
    directory: `${__dirname}/migrations`,
    extension: "ts",
  },
  seeds: {
    directory: `${__dirname}/seeds`,
    extension: "ts",
  },
};

export default config;
module.exports = config;
