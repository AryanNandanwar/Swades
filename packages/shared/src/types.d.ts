import type { ClinicalExtraction } from "./schema";
export type PromptStrategy = "zero_shot" | "few_shot" | "cot";
export type ModelName = "claude-haiku-4-5-20251001";
export interface RunConfig {
    strategy: PromptStrategy;
    model: ModelName;
    dataset_filter?: string[];
}
export interface Run {
    id: string;
    config: RunConfig;
    status: "pending" | "running" | "completed" | "failed" | "paused";
    started_at?: Date;
    completed_at?: Date;
    total_cases: number;
    completed_cases: number;
    total_cost_usd: number;
    total_tokens: TokenUsage;
    aggregate_metrics: AggregateMetrics;
    prompt_hash: string;
}
export interface TokenUsage {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_write_input_tokens: number;
}
export interface CaseResult {
    id: string;
    run_id: string;
    case_id: string;
    transcript: string;
    gold: ClinicalExtraction;
    prediction: ClinicalExtraction;
    metrics: CaseMetrics;
    attempts: LLMAttempt[];
    hallucinations: HallucinationReport;
    schema_valid: boolean;
    tokens_used: TokenUsage;
    cost_usd: number;
    duration_ms: number;
}
export interface CaseMetrics {
    chief_complaint_score: number;
    vitals_score: number;
    medications_f1: number;
    diagnoses_f1: number;
    plan_f1: number;
    follow_up_score: number;
    overall_score: number;
}
export interface AggregateMetrics {
    chief_complaint_avg: number;
    vitals_avg: number;
    medications_f1_avg: number;
    diagnoses_f1_avg: number;
    plan_f1_avg: number;
    follow_up_avg: number;
    overall_avg: number;
    hallucination_rate: number;
    schema_failure_rate: number;
}
export interface LLMAttempt {
    attempt_number: number;
    prompt: string;
    response: string;
    parsed_prediction?: ClinicalExtraction;
    validation_errors?: string[];
    tokens_used: TokenUsage;
    duration_ms: number;
    success: boolean;
}
export interface HallucinationReport {
    count: number;
    fields: string[];
    details: Array<{
        field: string;
        value: string;
        grounding_score: number;
    }>;
}
export interface CreateRunRequest {
    strategy: PromptStrategy;
    model: ModelName;
    dataset_filter?: string[];
}
export interface CreateRunResponse {
    run_id: string;
    status: string;
    estimated_cost_usd: number;
    estimated_duration_min: number;
}
export interface RunListResponse {
    runs: Run[];
    total: number;
}
export interface RunComparison {
    run1: Run;
    run2: Run;
    field_deltas: FieldDelta[];
    overall_winner: "run1" | "run2" | "tie";
}
export interface FieldDelta {
    field: keyof CaseMetrics;
    run1_value: number;
    run2_value: number;
    delta: number;
    winner: "run1" | "run2" | "tie";
    significance: "high" | "medium" | "low";
}
export interface ProgressUpdate {
    run_id: string;
    case_id?: string;
    completed_cases: number;
    total_cases: number;
    current_case?: {
        id: string;
        status: "started" | "extracting" | "evaluating" | "completed" | "failed";
        progress: number;
    };
    metrics?: AggregateMetrics;
    message?: string;
}
//# sourceMappingURL=types.d.ts.map