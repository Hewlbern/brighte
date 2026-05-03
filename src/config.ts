import dotenv from "dotenv";
dotenv.config();

export const config = {
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgresql://brighte:brighte@localhost:5432/brighte_eats",
  port: parseInt(process.env.PORT ?? "4000", 10),
  nodeEnv: process.env.NODE_ENV ?? "development",
} as const;
