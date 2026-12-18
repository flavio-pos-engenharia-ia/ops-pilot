import { z } from "zod";
import { seedMercadinho } from "../store/seed-mercadinho.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

const databasePathSchema = z.string().trim().min(1).default("./data/opspilot.db");
const store = new SqliteOpsStore(databasePathSchema.parse(process.env.OPSPILOT_DB));

try {
  seedMercadinho(store);
  console.log("Mercadinho fixture seeded into SQLite.");
} finally {
  store.close();
}
