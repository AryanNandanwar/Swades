import { randomUUID } from "crypto";
import { EventEmitter } from "events";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@test-evals/db";
import { runs, caseResults, llmAttempts } from "@test-evals/db";
import type { NewRun, NewCaseResult, NewLLMAttempt } from "@test-evals/db";
import type { 
  ClinicalExtraction, 
  PromptStrategy, 
  Run, 
  ProgressUpdate, 
  CreateRunRequest 
} from "@test-evals/shared";
import { ClinicalExtractor, promptStrategies } from "@test-evals/llm";
import { EvaluationService } from "./evaluate.service";
import { mapDbRunToRun } from "../utils/type-mappers";

interface RateLimiter {
  acquire(): Promise<void>;
  release(): void;
}

export class TokenBucketRateLimiter implements RateLimiter {
  private tokens: number;
  private lastRefill: number;
  private readonly capacity: number;
  private readonly refillRate: number; // tokens per second
  private waiters: Array<{ resolve: () => void; timeout: NodeJS.Timeout }> = [];

  constructor(capacity: number = 5, refillRate: number = 0.5) {
    this.capacity = capacity;
    this.refillRate = refillRate;
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  async acquire(): Promise<void> {
    this.refill();
    
    if (this.tokens >= 1) {
      this.tokens--;
      return;
    }

    // Need to wait
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w.timeout !== timeout);
        resolve();
      }, 2000); // Wait 2 seconds before retry
      
      this.waiters.push({ resolve, timeout });
    });
  }

  release(): void {
    // Token bucket doesn't need explicit release
    // Tokens are automatically refilled over time
  }

  private refill(): void {
    const now = Date.now();
    const timePassed = (now - this.lastRefill) / 1000;
    const tokensToAdd = Math.floor(timePassed * this.refillRate);
    
    if (tokensToAdd > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + tokensToAdd);
      this.lastRefill = now;
      
      // Resolve waiting requests
      while (this.waiters.length > 0 && this.tokens >= 1) {
        const waiter = this.waiters.shift();
        if (waiter) {
          clearTimeout(waiter.timeout);
          waiter.resolve();
          this.tokens--;
        }
      }
    }
  }
}

export class RunnerService extends EventEmitter {
  private extractor: ClinicalExtractor;
  private evaluator: EvaluationService;
  private rateLimiter: RateLimiter;
  private activeRuns = new Map<string, { status: "running" | "paused" | "stopped" }>();
  private maxConcurrentCases = 5;
  private activeCases = 0;

  constructor() {
    super();
    this.extractor = new ClinicalExtractor();
    this.evaluator = new EvaluationService();
    this.rateLimiter = new TokenBucketRateLimiter();
  }

  /**
   * Start a new evaluation run
   */
  async startRun(request: CreateRunRequest): Promise<{ runId: string; estimatedCost: number; estimatedDuration: number }> {
    const runId = randomUUID();
    
    // Load dataset
    const dataset = await this.loadDataset(request.dataset_filter);
    
    // Create run record
    const newRun: NewRun = {
      id: runId,
      strategy: request.strategy,
      model: request.model,
      status: "pending",
      totalCases: dataset.length,
      completedCases: 0,
      totalCostUsd: "0",
      totalTokens: {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_write_input_tokens: 0,
      },
      aggregateMetrics: {
        chief_complaint_avg: 0,
        vitals_avg: 0,
        medications_f1_avg: 0,
        diagnoses_f1_avg: 0,
        plan_f1_avg: 0,
        follow_up_avg: 0,
        overall_avg: 0,
        hallucination_rate: 0,
        schema_failure_rate: 0,
      },
      promptHash: this.calculatePromptHash(request.strategy),
      datasetFilter: request.dataset_filter || null,
    };

    await db.insert(runs).values(newRun);
    
    // Estimate cost and duration
    const estimatedCost = this.estimateCost(dataset.length, request.strategy);
    const estimatedDuration = this.estimateDuration(dataset.length);

    // Start the run asynchronously
    this.activeRuns.set(runId, { status: "running" });
    this.runEvaluation(runId, request.strategy, dataset).catch(console.error);

    return { runId, estimatedCost, estimatedDuration };
  }

  /**
   * Resume a paused or failed run
   */
  async resumeRun(runId: string): Promise<void> {
    const run = await db.query.runs.findFirst({
      where: eq(runs.id, runId),
    });

    if (!run) {
      throw new Error("Run not found");
    }

    if (run.status === "completed") {
      throw new Error("Run is already completed");
    }

    // Update status
    await db.update(runs)
      .set({ status: "running" })
      .where(eq(runs.id, runId));

    this.activeRuns.set(runId, { status: "running" });

    // Resume from last completed case
    const completedCases = await db.query.caseResults.findMany({
      where: eq(caseResults.runId, runId),
    });

    const dataset = await this.loadDataset(run.datasetFilter || undefined);
    const remainingDataset = dataset.filter(caseData => 
      !completedCases.some(result => result.caseId === caseData.id)
    );

    await this.runEvaluation(runId, run.strategy as PromptStrategy, remainingDataset);
  }

  /**
   * Stop a running run
   */
  async stopRun(runId: string): Promise<void> {
    const runStatus = this.activeRuns.get(runId);
    if (runStatus) {
      runStatus.status = "stopped";
    }

    await db.update(runs)
      .set({ status: "paused" })
      .where(eq(runs.id, runId));
  }

  /**
   * Get run status and progress
   */
  async getRunStatus(runId: string): Promise<Run | null> {
    const run = await db.query.runs.findFirst({
      where: eq(runs.id, runId),
      with: {
        caseResults: {
          orderBy: desc(caseResults.caseId),
          limit: 10,
        },
      },
    });

    return run ? mapDbRunToRun(run) : null;
  }

  /**
   * Get all runs
   */
  async getAllRuns(): Promise<Run[]> {
    const dbRuns = await db.query.runs.findMany({
      orderBy: desc(runs.startedAt),
    });
    return dbRuns.map(mapDbRunToRun);
  }

  /**
   * Main evaluation loop
   */
  private async runEvaluation(runId: string, strategy: PromptStrategy, dataset: Array<{ id: string; transcript: string; gold: ClinicalExtraction }>): Promise<void> {
    const promptStrategy = promptStrategies[strategy];
    let completedCount = 0;

    // Update run status to running
    await db.update(runs)
      .set({ 
        status: "running", 
        startedAt: new Date(),
        completedCases: 0 
      })
      .where(eq(runs.id, runId));

    this.emitProgress(runId, {
      run_id: runId,
      completed_cases: 0,
      total_cases: dataset.length,
      message: "Starting evaluation...",
    });

    // Process cases with concurrency control
    const casePromises = dataset.map(async (caseData) => {
      // Wait for available slot
      while (this.activeCases >= this.maxConcurrentCases) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      // Check if run is stopped
      const runStatus = this.activeRuns.get(runId);
      if (!runStatus || runStatus.status === "stopped") {
        throw new Error("Run stopped");
      }

      this.activeCases++;

      try {
        await this.processCase(runId, caseData, promptStrategy as any);
        completedCount++;

        // Update run progress
        await db.update(runs)
          .set({ completedCases: completedCount })
          .where(eq(runs.id, runId));

        this.emitProgress(runId, {
          run_id: runId,
          case_id: caseData.id,
          completed_cases: completedCount,
          total_cases: dataset.length,
          current_case: {
            id: caseData.id,
            status: "completed",
            progress: 100,
          },
          message: `Completed case ${caseData.id}`,
        });

      } catch (error) {
        console.error(`Error processing case ${caseData.id}:`, error);
        // Continue with other cases even if one fails
      } finally {
        this.activeCases--;
      }
    });

    // Wait for all cases to complete
    await Promise.allSettled(casePromises);

    // Calculate final metrics and mark as completed
    await this.finalizeRun(runId);
  }

  /**
   * Process a single case
   */
  private async processCase(
    runId: string, 
    caseData: { id: string; transcript: string; gold: ClinicalExtraction },
    strategy: PromptStrategy
  ): Promise<void> {
    // Check for existing result (idempotency)
    const existingResult = await db.query.caseResults.findFirst({
      where: and(eq(caseResults.runId, runId), eq(caseResults.caseId, caseData.id)),
    });

    if (existingResult) {
      return; // Already processed
    }

    // Rate limiting
    await this.rateLimiter.acquire();

    try {
      // Extract using LLM
      const extractionResult = await this.extractor.extract({
        strategy: promptStrategies[strategy],
        transcript: caseData.transcript,
        maxRetries: 3,
      });

      // Evaluate
      const evaluationResult = this.evaluator.evaluateCase(
        caseData.transcript,
        caseData.gold,
        extractionResult.extraction
      );

      // Save case result
      const newCaseResult: NewCaseResult = {
        id: randomUUID(),
        runId,
        caseId: caseData.id,
        transcript: caseData.transcript,
        gold: caseData.gold,
        prediction: extractionResult.extraction,
        metrics: evaluationResult.metrics,
        hallucinations: evaluationResult.hallucinations,
        schemaValid: true,
        tokensUsed: extractionResult.totalTokens,
        costUsd: extractionResult.totalCostUsd.toString(),
        durationMs: extractionResult.totalDurationMs,
      };

      await db.transaction(async (tx) => {
        await tx.insert(caseResults).values(newCaseResult);

        // Save LLM attempts
        for (const attempt of extractionResult.attempts) {
          const newAttempt: NewLLMAttempt = {
            id: randomUUID(),
            caseResultId: newCaseResult.id!,
            attemptNumber: attempt.attempt_number,
            prompt: attempt.prompt,
            response: attempt.response,
            parsedPrediction: attempt.parsed_prediction,
            validationErrors: attempt.validation_errors,
            tokensUsed: attempt.tokens_used,
            durationMs: attempt.duration_ms,
            success: attempt.success,
          };
          await tx.insert(llmAttempts).values(newAttempt);
        }
      });

    } finally {
      this.rateLimiter.release();
    }
  }

  /**
   * Finalize run and calculate aggregate metrics
   */
  private async finalizeRun(runId: string): Promise<void> {
    const allCaseResults = await db.query.caseResults.findMany({
      where: eq(caseResults.runId, runId),
    });

    if (allCaseResults.length === 0) {
      await db.update(runs)
        .set({ 
          status: "failed", 
          completedAt: new Date(),
          aggregateMetrics: {
            chief_complaint_avg: 0,
            vitals_avg: 0,
            medications_f1_avg: 0,
            diagnoses_f1_avg: 0,
            plan_f1_avg: 0,
            follow_up_avg: 0,
            overall_avg: 0,
            hallucination_rate: 0,
            schema_failure_rate: 0,
          }
        })
        .where(eq(runs.id, runId));
      return;
    }

    // Calculate aggregate metrics
    const aggregateMetrics = {
      chief_complaint_avg: this.average(allCaseResults.map((r: any) => r.metrics.chief_complaint_score)),
      vitals_avg: this.average(allCaseResults.map((r: any) => r.metrics.vitals_score)),
      medications_f1_avg: this.average(allCaseResults.map((r: any) => r.metrics.medications_f1)),
      diagnoses_f1_avg: this.average(allCaseResults.map((r: any) => r.metrics.diagnoses_f1)),
      plan_f1_avg: this.average(allCaseResults.map((r: any) => r.metrics.plan_f1)),
      follow_up_avg: this.average(allCaseResults.map((r: any) => r.metrics.follow_up_score)),
      overall_avg: this.average(allCaseResults.map((r: any) => r.metrics.overall_score)),
      hallucination_rate: allCaseResults.filter((r: any) => r.hallucinations.count > 0).length / allCaseResults.length,
      schema_failure_rate: allCaseResults.filter((r: any) => !r.schemaValid).length / allCaseResults.length,
    };

    // Calculate totals
    const totalCostUsd = allCaseResults.reduce((sum: number, r: any) => sum + parseFloat(r.costUsd), 0);
    const totalTokens = allCaseResults.reduce(
      (sum: any, r: any) => ({
        input_tokens: sum.input_tokens + r.tokensUsed.input_tokens,
        output_tokens: sum.output_tokens + r.tokensUsed.output_tokens,
        cache_read_input_tokens: sum.cache_read_input_tokens + r.tokensUsed.cache_read_input_tokens,
        cache_write_input_tokens: sum.cache_write_input_tokens + r.tokensUsed.cache_write_input_tokens,
      }),
      { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_write_input_tokens: 0 }
    );

    await db.update(runs)
      .set({
        status: "completed",
        completedAt: new Date(),
        completedCases: allCaseResults.length,
        totalCostUsd: totalCostUsd.toString(),
        totalTokens,
        aggregateMetrics,
      })
      .where(eq(runs.id, runId));

    this.emitProgress(runId, {
      run_id: runId,
      completed_cases: allCaseResults.length,
      total_cases: allCaseResults.length,
      metrics: aggregateMetrics,
      message: "Evaluation completed successfully",
    });

    this.activeRuns.delete(runId);
  }

  /**
   * Load dataset from files
   */
  private async loadDataset(filter?: string[]): Promise<Array<{ id: string; transcript: string; gold: ClinicalExtraction }>> {
    const fs = await import("fs/promises");
    const path = await import("path");
    
    const dataDir = path.join(process.cwd(), "data");
    const transcriptsDir = path.join(dataDir, "transcripts");
    const goldDir = path.join(dataDir, "gold");

    const transcriptFiles = await fs.readdir(transcriptsDir);
    const caseIds = filter || transcriptFiles
      .filter(f => f.endsWith(".txt"))
      .map(f => f.replace(".txt", ""));

    const dataset = [];

    for (const caseId of caseIds) {
      try {
        const transcriptPath = path.join(transcriptsDir, `${caseId}.txt`);
        const goldPath = path.join(goldDir, `${caseId}.json`);

        const transcript = await fs.readFile(transcriptPath, "utf-8");
        const gold = JSON.parse(await fs.readFile(goldPath, "utf-8"));

        dataset.push({ id: caseId, transcript, gold });
      } catch (error) {
        console.error(`Error loading case ${caseId}:`, error);
      }
    }

    return dataset;
  }

  /**
   * Emit progress update
   */
  private emitProgress(_runId: string, update: ProgressUpdate): void {
    this.emit("progress", update);
  }

  /**
   * Helper methods
   */
  private average(numbers: number[]): number {
    return numbers.length === 0 ? 0 : numbers.reduce((a, b) => a + b, 0) / numbers.length;
  }

  private calculatePromptHash(strategy: PromptStrategy): string {
    const strategyObj = promptStrategies[strategy];
    const content = strategyObj.systemPrompt + strategyObj.name;
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16);
  }

  private estimateCost(numCases: number, strategy: PromptStrategy): number {
    // Rough estimates based on strategy complexity
    const tokensPerCase = strategy === "zero_shot" ? 800 : strategy === "few_shot" ? 1200 : 1500;
    const inputCostPer1M = 0.00025;
    const outputCostPer1M = 0.00125;
    
    const inputTokens = tokensPerCase * numCases;
    const outputTokens = 200 * numCases; // Rough estimate
    
    return (
      (inputTokens * inputCostPer1M) / 1_000_000 +
      (outputTokens * outputCostPer1M) / 1_000_000
    );
  }

  private estimateDuration(numCases: number): number {
    // Rough estimate: 2-3 seconds per case with rate limiting
    return numCases * 3 / 60; // Return in minutes
  }
}
