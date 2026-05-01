import { 
  pgTable, 
  uuid, 
  timestamp, 
  json, 
  integer, 
  numeric, 
  text, 
  boolean,
  index
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// Evaluation runs table
export const runs = pgTable("runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  strategy: text("strategy").notNull(), // "zero_shot" | "few_shot" | "cot"
  model: text("model").notNull(), // "claude-haiku-4-5-20251001"
  status: text("status").notNull().default("pending"), // "pending" | "running" | "completed" | "failed" | "paused"
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  totalCases: integer("total_cases").notNull().default(50),
  completedCases: integer("completed_cases").notNull().default(0),
  totalCostUsd: numeric("total_cost_usd", { precision: 10, scale: 6 }).notNull().default("0"),
  totalTokens: json("total_tokens").notNull().$type<{
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_write_input_tokens: number;
  }>(),
  aggregateMetrics: json("aggregate_metrics").notNull().$type<{
    chief_complaint_avg: number;
    vitals_avg: number;
    medications_f1_avg: number;
    diagnoses_f1_avg: number;
    plan_f1_avg: number;
    follow_up_avg: number;
    overall_avg: number;
    hallucination_rate: number;
    schema_failure_rate: number;
  }>(),
  promptHash: text("prompt_hash").notNull(),
  datasetFilter: json("dataset_filter").$type<string[] | null>(),
}, (table) => ({
  statusIndex: index("runs_status_idx").on(table.status),
  strategyIndex: index("runs_strategy_idx").on(table.strategy),
  modelIndex: index("runs_model_idx").on(table.model),
}));

// Case results table
export const caseResults = pgTable("case_results", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  caseId: text("case_id").notNull(),
  transcript: text("transcript").notNull(),
  gold: json("gold").notNull(),
  prediction: json("prediction").notNull(),
  metrics: json("metrics").notNull().$type<{
    chief_complaint_score: number;
    vitals_score: number;
    medications_f1: number;
    diagnoses_f1: number;
    plan_f1: number;
    follow_up_score: number;
    overall_score: number;
  }>(),
  hallucinations: json("hallucinations").notNull().$type<{
    count: number;
    fields: string[];
    details: Array<{
      field: string;
      value: string;
      grounding_score: number;
    }>;
  }>(),
  schemaValid: boolean("schema_valid").notNull().default(true),
  tokensUsed: json("tokens_used").notNull().$type<{
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_write_input_tokens: number;
  }>(),
  costUsd: numeric("cost_usd", { precision: 10, scale: 6 }).notNull().default("0"),
  durationMs: integer("duration_ms").notNull().default(0),
}, (table) => ({
  runIdIndex: index("case_results_run_id_idx").on(table.runId),
  caseIdIndex: index("case_results_case_id_idx").on(table.caseId),
  runCaseUnique: index("case_results_run_case_unique").on(table.runId, table.caseId),
}));

// LLM attempts table for debugging
export const llmAttempts = pgTable("llm_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseResultId: uuid("case_result_id").notNull().references(() => caseResults.id, { onDelete: "cascade" }),
  attemptNumber: integer("attempt_number").notNull(),
  prompt: text("prompt").notNull(),
  response: text("response").notNull(),
  parsedPrediction: json("parsed_prediction"),
  validationErrors: json("validation_errors").$type<string[] | null>(),
  tokensUsed: json("tokens_used").notNull().$type<{
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_write_input_tokens: number;
  }>(),
  durationMs: integer("duration_ms").notNull().default(0),
  success: boolean("success").notNull().default(false),
}, (table) => ({
  caseResultIdIndex: index("llm_attempts_case_result_id_idx").on(table.caseResultId),
  attemptNumberIndex: index("llm_attempts_attempt_number_idx").on(table.attemptNumber),
}));

// Relations
export const runsRelations = relations(runs, ({ many }) => ({
  caseResults: many(caseResults),
}));

export const caseResultsRelations = relations(caseResults, ({ one, many }) => ({
  run: one(runs, {
    fields: [caseResults.runId],
    references: [runs.id],
  }),
  attempts: many(llmAttempts),
}));

export const llmAttemptsRelations = relations(llmAttempts, ({ one }) => ({
  caseResult: one(caseResults, {
    fields: [llmAttempts.caseResultId],
    references: [caseResults.id],
  }),
}));

// Types for use in application
export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;
export type CaseResult = typeof caseResults.$inferSelect;
export type NewCaseResult = typeof caseResults.$inferInsert;
export type LLMAttempt = typeof llmAttempts.$inferSelect;
export type NewLLMAttempt = typeof llmAttempts.$inferInsert;
