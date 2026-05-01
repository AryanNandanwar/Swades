import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@test-evals/db";
import { caseResults, llmAttempts } from "@test-evals/db";
import type { 
  CreateRunRequest, 
  CreateRunResponse, 
  RunListResponse, 
  RunComparison,
  FieldDelta 
} from "@test-evals/shared";
import { RunnerService } from "../services/runner.service";

const runnerService = new RunnerService();

export const evaluationRoutes = new Hono();

// POST /api/v1/runs - Start new evaluation run
evaluationRoutes.post("/runs", async (c) => {
  try {
    const body = await c.req.json() as CreateRunRequest;
    
    // Validate request
    if (!body.strategy || !body.model) {
      return c.json({ error: "Missing required fields: strategy, model" }, 400);
    }

    const { runId, estimatedCost, estimatedDuration } = await runnerService.startRun(body);

    const response: CreateRunResponse = {
      run_id: runId,
      status: "started",
      estimated_cost_usd: estimatedCost,
      estimated_duration_min: estimatedDuration,
    };

    return c.json(response);
  } catch (error) {
    console.error("Error starting run:", error);
    return c.json({ error: "Failed to start evaluation run" }, 500);
  }
});

// POST /api/v1/runs/:id/resume - Resume a paused run
evaluationRoutes.post("/runs/:id/resume", async (c) => {
  try {
    const runId = c.req.param("id");
    await runnerService.resumeRun(runId);
    return c.json({ status: "resumed" });
  } catch (error) {
    console.error("Error resuming run:", error);
    return c.json({ error: "Failed to resume run" }, 500);
  }
});

// POST /api/v1/runs/:id/stop - Stop a running run
evaluationRoutes.post("/runs/:id/stop", async (c) => {
  try {
    const runId = c.req.param("id");
    await runnerService.stopRun(runId);
    return c.json({ status: "stopped" });
  } catch (error) {
    console.error("Error stopping run:", error);
    return c.json({ error: "Failed to stop run" }, 500);
  }
});

// GET /api/v1/runs - List all runs
evaluationRoutes.get("/runs", async (c) => {
  try {
    const allRuns = await runnerService.getAllRuns();
    
    const response: RunListResponse = {
      runs: allRuns,
      total: allRuns.length,
    };

    return c.json(response);
  } catch (error) {
    console.error("Error listing runs:", error);
    return c.json({ error: "Failed to list runs" }, 500);
  }
});

// GET /api/v1/runs/:id - Get run details
evaluationRoutes.get("/runs/:id", async (c) => {
  try {
    const runId = c.req.param("id");
    const run = await runnerService.getRunStatus(runId);
    
    if (!run) {
      return c.json({ error: "Run not found" }, 404);
    }

    return c.json(run);
  } catch (error) {
    console.error("Error getting run details:", error);
    return c.json({ error: "Failed to get run details" }, 500);
  }
});

// GET /api/v1/runs/:id/results - Get case results for a run
evaluationRoutes.get("/runs/:id/results", async (c) => {
  try {
    const runId = c.req.param("id");
    const limit = parseInt(c.req.query("limit") || "50");
    const offset = parseInt(c.req.query("offset") || "0");

    const results = await db.query.caseResults.findMany({
      where: eq(caseResults.runId, runId),
      orderBy: desc(caseResults.caseId),
      limit,
      offset,
      with: {
        attempts: {
          orderBy: desc(llmAttempts.attemptNumber),
        },
      },
    });

    return c.json(results);
  } catch (error) {
    console.error("Error getting run results:", error);
    return c.json({ error: "Failed to get run results" }, 500);
  }
});

// GET /api/v1/runs/:id/results/:caseId - Get specific case result
evaluationRoutes.get("/runs/:id/results/:caseId", async (c) => {
  try {
    const runId = c.req.param("id");
    const caseId = c.req.param("caseId");

    const result = await db.query.caseResults.findFirst({
      where: and(eq(caseResults.runId, runId), eq(caseResults.caseId, caseId)),
      with: {
        attempts: {
          orderBy: desc(llmAttempts.attemptNumber),
        },
      },
    });

    if (!result) {
      return c.json({ error: "Case result not found" }, 404);
    }

    return c.json(result);
  } catch (error) {
    console.error("Error getting case result:", error);
    return c.json({ error: "Failed to get case result" }, 500);
  }
});

// GET /api/v1/runs/:id/compare/:otherId - Compare two runs
evaluationRoutes.get("/runs/:id/compare/:otherId", async (c) => {
  try {
    const runId = c.req.param("id");
    const otherId = c.req.param("otherId");

    const run1 = await runnerService.getRunStatus(runId);
    const run2 = await runnerService.getRunStatus(otherId);

    if (!run1 || !run2) {
      return c.json({ error: "One or both runs not found" }, 404);
    }

    // Calculate field deltas
    const fieldDeltas: FieldDelta[] = [
      {
        field: "chief_complaint_score",
        run1_value: run1.aggregate_metrics.chief_complaint_avg,
        run2_value: run2.aggregate_metrics.chief_complaint_avg,
        delta: run2.aggregate_metrics.chief_complaint_avg - run1.aggregate_metrics.chief_complaint_avg,
        winner: run2.aggregate_metrics.chief_complaint_avg > run1.aggregate_metrics.chief_complaint_avg ? "run2" : 
                run1.aggregate_metrics.chief_complaint_avg > run2.aggregate_metrics.chief_complaint_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.chief_complaint_avg - run1.aggregate_metrics.chief_complaint_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.chief_complaint_avg - run1.aggregate_metrics.chief_complaint_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "vitals_score",
        run1_value: run1.aggregate_metrics.vitals_avg,
        run2_value: run2.aggregate_metrics.vitals_avg,
        delta: run2.aggregate_metrics.vitals_avg - run1.aggregate_metrics.vitals_avg,
        winner: run2.aggregate_metrics.vitals_avg > run1.aggregate_metrics.vitals_avg ? "run2" : 
                run1.aggregate_metrics.vitals_avg > run2.aggregate_metrics.vitals_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.vitals_avg - run1.aggregate_metrics.vitals_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.vitals_avg - run1.aggregate_metrics.vitals_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "medications_f1",
        run1_value: run1.aggregate_metrics.medications_f1_avg,
        run2_value: run2.aggregate_metrics.medications_f1_avg,
        delta: run2.aggregate_metrics.medications_f1_avg - run1.aggregate_metrics.medications_f1_avg,
        winner: run2.aggregate_metrics.medications_f1_avg > run1.aggregate_metrics.medications_f1_avg ? "run2" : 
                run1.aggregate_metrics.medications_f1_avg > run2.aggregate_metrics.medications_f1_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.medications_f1_avg - run1.aggregate_metrics.medications_f1_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.medications_f1_avg - run1.aggregate_metrics.medications_f1_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "diagnoses_f1",
        run1_value: run1.aggregate_metrics.diagnoses_f1_avg,
        run2_value: run2.aggregate_metrics.diagnoses_f1_avg,
        delta: run2.aggregate_metrics.diagnoses_f1_avg - run1.aggregate_metrics.diagnoses_f1_avg,
        winner: run2.aggregate_metrics.diagnoses_f1_avg > run1.aggregate_metrics.diagnoses_f1_avg ? "run2" : 
                run1.aggregate_metrics.diagnoses_f1_avg > run2.aggregate_metrics.diagnoses_f1_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.diagnoses_f1_avg - run1.aggregate_metrics.diagnoses_f1_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.diagnoses_f1_avg - run1.aggregate_metrics.diagnoses_f1_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "plan_f1",
        run1_value: run1.aggregate_metrics.plan_f1_avg,
        run2_value: run2.aggregate_metrics.plan_f1_avg,
        delta: run2.aggregate_metrics.plan_f1_avg - run1.aggregate_metrics.plan_f1_avg,
        winner: run2.aggregate_metrics.plan_f1_avg > run1.aggregate_metrics.plan_f1_avg ? "run2" : 
                run1.aggregate_metrics.plan_f1_avg > run2.aggregate_metrics.plan_f1_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.plan_f1_avg - run1.aggregate_metrics.plan_f1_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.plan_f1_avg - run1.aggregate_metrics.plan_f1_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "follow_up_score",
        run1_value: run1.aggregate_metrics.follow_up_avg,
        run2_value: run2.aggregate_metrics.follow_up_avg,
        delta: run2.aggregate_metrics.follow_up_avg - run1.aggregate_metrics.follow_up_avg,
        winner: run2.aggregate_metrics.follow_up_avg > run1.aggregate_metrics.follow_up_avg ? "run2" : 
                run1.aggregate_metrics.follow_up_avg > run2.aggregate_metrics.follow_up_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.follow_up_avg - run1.aggregate_metrics.follow_up_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.follow_up_avg - run1.aggregate_metrics.follow_up_avg) > 0.05 ? "medium" : "low",
      },
      {
        field: "overall_score",
        run1_value: run1.aggregate_metrics.overall_avg,
        run2_value: run2.aggregate_metrics.overall_avg,
        delta: run2.aggregate_metrics.overall_avg - run1.aggregate_metrics.overall_avg,
        winner: run2.aggregate_metrics.overall_avg > run1.aggregate_metrics.overall_avg ? "run2" : 
                run1.aggregate_metrics.overall_avg > run2.aggregate_metrics.overall_avg ? "run1" : "tie",
        significance: Math.abs(run2.aggregate_metrics.overall_avg - run1.aggregate_metrics.overall_avg) > 0.1 ? "high" :
                     Math.abs(run2.aggregate_metrics.overall_avg - run1.aggregate_metrics.overall_avg) > 0.05 ? "medium" : "low",
      },
    ];

    // Determine overall winner
    const run1Wins = fieldDeltas.filter(d => d.winner === "run1").length;
    const run2Wins = fieldDeltas.filter(d => d.winner === "run2").length;
    const overallWinner = run1Wins > run2Wins ? "run1" : run2Wins > run1Wins ? "run2" : "tie";

    const comparison: RunComparison = {
      run1,
      run2,
      field_deltas: fieldDeltas,
      overall_winner: overallWinner,
    };

    return c.json(comparison);
  } catch (error) {
    console.error("Error comparing runs:", error);
    return c.json({ error: "Failed to compare runs" }, 500);
  }
});

// GET /api/v1/runs/:id/stream - SSE endpoint for progress updates
evaluationRoutes.get("/runs/:id/stream", async (c) => {
  const runId = c.req.param("id");
  
  return streamSSE(c, async (stream) => {
    const onProgress = (update: any) => {
      if (update.run_id === runId) {
        stream.writeSSE({
          data: JSON.stringify(update),
          event: "progress",
        });
      }
    };

    runnerService.on("progress", onProgress);

    // Send initial status
    const run = await runnerService.getRunStatus(runId);
    if (run) {
      stream.writeSSE({
        data: JSON.stringify({
          run_id: runId,
          completed_cases: run.completed_cases,
          total_cases: run.total_cases,
          status: run.status,
        }),
        event: "status",
      });
    }

    // Keep connection alive
    const heartbeat = setInterval(() => {
      stream.writeSSE({ data: "ping", event: "heartbeat" });
    }, 30000);

    // Clean up on disconnect
    stream.onAbort(() => {
      clearInterval(heartbeat);
      runnerService.off("progress", onProgress);
    });

    // Wait for run completion or timeout
    let completed = false;
    const checkInterval = setInterval(async () => {
      if (completed) return;
      
      const currentRun = await runnerService.getRunStatus(runId);
      if (currentRun && (currentRun.status === "completed" || currentRun.status === "failed")) {
        completed = true;
        clearInterval(checkInterval);
        clearInterval(heartbeat);
        runnerService.off("progress", onProgress);
        
        stream.writeSSE({
          data: JSON.stringify({
            run_id: runId,
            status: currentRun.status,
            completed_cases: currentRun.completed_cases,
            total_cases: currentRun.total_cases,
            metrics: currentRun.aggregate_metrics,
          }),
          event: "completed",
        });
        
        stream.close();
      }
    }, 2000);

    // Timeout after 10 minutes
    setTimeout(() => {
      if (!completed) {
        clearInterval(checkInterval);
        clearInterval(heartbeat);
        runnerService.off("progress", onProgress);
        stream.close();
      }
    }, 600000);
  });
});
