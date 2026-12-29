import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc } from "drizzle-orm";
import * as schema from "./schema";

const scoreRow = z.object({
  id: z.number(),
  score: z.number(),
  wave: z.number(),
  kills: z.number(),
  created_at: z.string(),
});

export const Actions = {
  getLeaderboard: defineAction({
    description: "Returns the top 10 finished runs and the all-time best score.",
    request: z.object({}),
    response: z.object({
      top: z.array(scoreRow),
      best: z.number(),
      runs: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.scores)
        .orderBy(desc(schema.scores.score))
        .limit(10);
      const all = await db.select({ id: schema.scores.id }).from(schema.scores);
      return {
        top: rows.map((r) => ({
          id: r.id,
          score: r.score,
          wave: r.wave,
          kills: r.kills,
          created_at: r.createdAt.toISOString(),
        })),
        best: rows[0]?.score ?? 0,
        runs: all.length,
      };
    },
  }),

  submitScore: defineAction({
    description: "Records a finished run and returns whether it set a new best.",
    request: z.object({
      score: z.number().int().min(0).max(10_000_000),
      wave: z.number().int().min(1).max(999),
      kills: z.number().int().min(0).max(100_000),
    }),
    response: z.object({
      id: z.number(),
      isBest: z.boolean(),
      best: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const before = await db
        .select()
        .from(schema.scores)
        .orderBy(desc(schema.scores.score))
        .limit(1);
      const prevBest = before[0]?.score ?? 0;
      const [inserted] = await db
        .insert(schema.scores)
        .values({ score: args.score, wave: args.wave, kills: args.kills })
        .returning();
      if (!inserted) throw new Error("submitScore: insert returned no rows");
      ctx.invalidateQueries();
      return {
        id: inserted.id,
        isBest: args.score > prevBest,
        best: Math.max(prevBest, args.score),
      };
    },
  }),
} satisfies ActionsModule;
