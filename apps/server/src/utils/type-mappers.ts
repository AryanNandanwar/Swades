import type { Run as DbRun, CaseResult as DbCaseResult } from "@test-evals/db";
import type { Run, CaseResult, ClinicalExtraction } from "@test-evals/shared";

/**
 * Convert database Run type (camelCase) to shared package Run type (snake_case)
 */
export function mapDbRunToRun(dbRun: DbRun): Run {
  return {
    id: dbRun.id,
    config: {
      strategy: dbRun.strategy as any,
      model: dbRun.model as any,
      dataset_filter: dbRun.datasetFilter || undefined,
    },
    status: dbRun.status as any,
    started_at: dbRun.startedAt || undefined,
    completed_at: dbRun.completedAt || undefined,
    total_cases: dbRun.totalCases,
    completed_cases: dbRun.completedCases,
    total_cost_usd: parseFloat(dbRun.totalCostUsd),
    total_tokens: dbRun.totalTokens,
    aggregate_metrics: dbRun.aggregateMetrics,
    prompt_hash: dbRun.promptHash,
  };
}

/**
 * Convert database CaseResult type (camelCase) to shared package CaseResult type (snake_case)
 */
export function mapDbCaseResultToCaseResult(dbCaseResult: DbCaseResult & { attempts?: any[] }): CaseResult {
  return {
    id: dbCaseResult.id,
    run_id: dbCaseResult.runId,
    case_id: dbCaseResult.caseId,
    transcript: dbCaseResult.transcript,
    gold: dbCaseResult.gold as ClinicalExtraction,
    prediction: dbCaseResult.prediction as ClinicalExtraction,
    metrics: dbCaseResult.metrics,
    attempts: dbCaseResult.attempts || [],
    hallucinations: dbCaseResult.hallucinations,
    schema_valid: dbCaseResult.schemaValid,
    tokens_used: dbCaseResult.tokensUsed,
    cost_usd: parseFloat(dbCaseResult.costUsd),
    duration_ms: dbCaseResult.durationMs,
  };
}
