#!/usr/bin/env bun
import { Command } from "commander";
import { RunnerService } from "../apps/server/src/services/runner.service";
const program = new Command();
program
    .name("eval")
    .description("HEALOSBENCH CLI - Run clinical extraction evaluations")
    .version("1.0.0");
program
    .command("run")
    .description("Start a new evaluation run")
    .option("-s, --strategy <strategy>", "Prompt strategy", "zero_shot")
    .option("-m, --model <model>", "Model to use", "claude-haiku-4-5-20251001")
    .option("-f, --filter <cases>", "Comma-separated case IDs to filter")
    .option("-w, --watch", "Watch progress in real-time", false)
    .action(async (options) => {
    try {
        const runner = new RunnerService();
        const request = {
            strategy: options.strategy,
            model: options.model,
            dataset_filter: options.filter ? options.filter.split(",").map((id) => id.trim()) : undefined,
        };
        console.log(`🚀 Starting evaluation run...`);
        console.log(`Strategy: ${options.strategy}`);
        console.log(`Model: ${options.model}`);
        if (options.filter) {
            console.log(`Filter: ${options.filter}`);
        }
        console.log("");
        const { runId, estimatedCost, estimatedDuration } = await runner.startRun(request);
        console.log(`✅ Run started with ID: ${runId}`);
        console.log(`💰 Estimated cost: $${estimatedCost.toFixed(4)}`);
        console.log(`⏱️  Estimated duration: ${estimatedDuration.toFixed(1)} minutes`);
        console.log("");
        if (options.watch) {
            // Watch progress
            await watchProgress(runId, runner);
        }
        else {
            console.log(`📊 Run progress: http://localhost:8787/api/v1/runs/${runId}/stream`);
            console.log(`🔍 Run details: http://localhost:8787/api/v1/runs/${runId}`);
            console.log("");
            console.log("Use 'bun run eval status <run-id>' to check progress");
        }
    }
    catch (error) {
        console.error("❌ Error starting run:", error);
        process.exit(1);
    }
});
program
    .command("status")
    .description("Check status of a run")
    .argument("<run-id>", "Run ID to check")
    .action(async (runId) => {
    try {
        const runner = new RunnerService();
        const run = await runner.getRunStatus(runId);
        if (!run) {
            console.error("❌ Run not found");
            process.exit(1);
        }
        console.log(`📊 Run Status: ${run.id}`);
        console.log(`Strategy: ${run.config.strategy}`);
        console.log(`Model: ${run.config.model}`);
        console.log(`Status: ${run.status}`);
        console.log(`Progress: ${run.completed_cases}/${run.total_cases} cases`);
        if (run.started_at) {
            console.log(`Started: ${run.started_at.toLocaleString()}`);
        }
        if (run.completed_at) {
            console.log(`Completed: ${run.completed_at.toLocaleString()}`);
        }
        console.log(`Cost: $${run.total_cost_usd.toFixed(4)}`);
        if (run.status === "completed") {
            console.log("");
            console.log("📈 Results:");
            console.log(`Overall Score: ${(run.aggregate_metrics.overall_avg * 100).toFixed(1)}%`);
            console.log(`Chief Complaint: ${(run.aggregate_metrics.chief_complaint_avg * 100).toFixed(1)}%`);
            console.log(`Vitals: ${(run.aggregate_metrics.vitals_avg * 100).toFixed(1)}%`);
            console.log(`Medications F1: ${(run.aggregate_metrics.medications_f1_avg * 100).toFixed(1)}%`);
            console.log(`Diagnoses F1: ${(run.aggregate_metrics.diagnoses_f1_avg * 100).toFixed(1)}%`);
            console.log(`Plan F1: ${(run.aggregate_metrics.plan_f1_avg * 100).toFixed(1)}%`);
            console.log(`Follow-up: ${(run.aggregate_metrics.follow_up_avg * 100).toFixed(1)}%`);
            console.log(`Hallucination Rate: ${(run.aggregate_metrics.hallucination_rate * 100).toFixed(1)}%`);
            console.log(`Schema Failure Rate: ${(run.aggregate_metrics.schema_failure_rate * 100).toFixed(1)}%`);
        }
    }
    catch (error) {
        console.error("❌ Error checking status:", error);
        process.exit(1);
    }
});
program
    .command("list")
    .description("List all runs")
    .option("-l, --limit <limit>", "Number of runs to show", "10")
    .action(async (options) => {
    try {
        const runner = new RunnerService();
        const allRuns = await runner.getAllRuns();
        const limit = parseInt(options.limit);
        const runs = allRuns.slice(0, limit);
        if (runs.length === 0) {
            console.log("No runs found");
            return;
        }
        console.log(`📋 Recent Runs (showing ${runs.length} of ${allRuns.length}):`);
        console.log("");
        for (const run of runs) {
            const statusIcon = getStatusIcon(run.status);
            const progress = run.total_cases > 0 ? (run.completed_cases / run.total_cases * 100).toFixed(0) : "0";
            console.log(`${statusIcon} ${run.id}`);
            console.log(`   ${run.config.strategy} • ${run.config.model} • ${progress}% complete`);
            console.log(`   Cost: $${run.total_cost_usd.toFixed(4)}`);
            if (run.status === "completed") {
                console.log(`   Score: ${(run.aggregate_metrics.overall_avg * 100).toFixed(1)}%`);
            }
            console.log("");
        }
    }
    catch (error) {
        console.error("❌ Error listing runs:", error);
        process.exit(1);
    }
});
program
    .command("compare")
    .description("Compare two runs")
    .argument("<run1>", "First run ID")
    .argument("<run2>", "Second run ID")
    .action(async (run1Id, run2Id) => {
    try {
        const runner = new RunnerService();
        const run1 = await runner.getRunStatus(run1Id);
        const run2 = await runner.getRunStatus(run2Id);
        if (!run1 || !run2) {
            console.error("❌ One or both runs not found");
            process.exit(1);
        }
        console.log(`🔍 Comparing runs:`);
        console.log(`Run 1: ${run1Id} (${run1.config.strategy})`);
        console.log(`Run 2: ${run2Id} (${run2.config.strategy})`);
        console.log("");
        // Calculate field deltas
        const fields = [
            { name: "Chief Complaint", key: "chief_complaint_avg" },
            { name: "Vitals", key: "vitals_avg" },
            { name: "Medications F1", key: "medications_f1_avg" },
            { name: "Diagnoses F1", key: "diagnoses_f1_avg" },
            { name: "Plan F1", key: "plan_f1_avg" },
            { name: "Follow-up", key: "follow_up_avg" },
            { name: "Overall", key: "overall_avg" },
        ];
        let run1Wins = 0;
        let run2Wins = 0;
        console.log("Field Comparison:");
        for (const field of fields) {
            const val1 = run1.aggregate_metrics[field.key];
            const val2 = run2.aggregate_metrics[field.key];
            const diff = val2 - val1;
            const winner = diff > 0 ? "Run 2" : diff < 0 ? "Run 1" : "Tie";
            if (winner === "Run 1")
                run1Wins++;
            if (winner === "Run 2")
                run2Wins++;
            const icon = winner === "Run 1" ? "🏆" : winner === "Run 2" ? "🥈" : "➖";
            const diffStr = diff >= 0 ? `+${(diff * 100).toFixed(1)}` : `${(diff * 100).toFixed(1)}`;
            console.log(`${icon} ${field.name}: ${(val1 * 100).toFixed(1)}% → ${(val2 * 100).toFixed(1)}% (${diffStr}%)`);
        }
        console.log("");
        console.log(`🏆 Overall Winner: ${run1Wins > run2Wins ? "Run 1" : run2Wins > run1Wins ? "Run 2" : "Tie"} (${run1Wins}-${run2Wins})`);
        // Cost comparison
        const cost1 = run1.total_cost_usd;
        const cost2 = run2.total_cost_usd;
        const costDiff = cost2 - cost1;
        console.log(`💰 Cost: $${cost1.toFixed(4)} → $${cost2.toFixed(4)} (${costDiff >= 0 ? '+' : ''}${costDiff.toFixed(4)})`);
    }
    catch (error) {
        console.error("❌ Error comparing runs:", error);
        process.exit(1);
    }
});
async function watchProgress(runId, runner) {
    console.log("👀 Watching progress... (Ctrl+C to stop)");
    console.log("");
    const onProgress = (update) => {
        if (update.run_id === runId) {
            const progress = update.total_cases > 0 ? (update.completed_cases / update.total_cases * 100).toFixed(0) : "0";
            // Clear line and show progress
            process.stdout.write(`\r⏳ Progress: ${update.completed_cases}/${update.total_cases} (${progress}%)`);
            if (update.current_case) {
                process.stdout.write(` - ${update.current_case.id}`);
            }
        }
    };
    runner.on("progress", onProgress);
    // Check for completion
    const checkInterval = setInterval(async () => {
        const run = await runner.getRunStatus(runId);
        if (run && (run.status === "completed" || run.status === "failed")) {
            clearInterval(checkInterval);
            runner.off("progress", onProgress);
            console.log("\n");
            console.log(`✅ Run ${run.status}!`);
            if (run.status === "completed") {
                console.log(`📊 Final Score: ${(run.aggregate_metrics.overall_avg * 100).toFixed(1)}%`);
                console.log(`💰 Total Cost: $${run.total_cost_usd.toFixed(4)}`);
                console.log(`⏱️  Duration: ${run.completed_at && run.started_at ?
                    Math.round((run.completed_at.getTime() - run.started_at.getTime()) / 1000 / 60) : 0} minutes`);
            }
            process.exit(0);
        }
    }, 2000);
    // Handle Ctrl+C
    process.on("SIGINT", () => {
        clearInterval(checkInterval);
        runner.off("progress", onProgress);
        console.log("\n");
        console.log("👋 Stopped watching. Run continues in background.");
        console.log(`📊 Check status: bun run eval status ${runId}`);
        process.exit(0);
    });
}
function getStatusIcon(status) {
    switch (status) {
        case "pending": return "⏳";
        case "running": return "🏃";
        case "completed": return "✅";
        case "failed": return "❌";
        case "paused": return "⏸️";
        default: return "❓";
    }
}
program.parse();
