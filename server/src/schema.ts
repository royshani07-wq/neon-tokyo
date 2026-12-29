import { integer, sqliteTable } from "drizzle-orm/sqlite-core";

// One row per finished run; the leaderboard and personal best read from here.
export const scores = sqliteTable("scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  score: integer("score").notNull(),
  wave: integer("wave").notNull(),
  kills: integer("kills").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
