"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { Run, CaseResult } from "@test-evals/shared";

export default function RunDetailPage() {
  const params = useParams();
  const runId = params.id as string;

  const [run, setRun] = useState<Run | null>(null);
  const [caseResults, setCaseResults] = useState<CaseResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (runId) {
      fetchRunDetails();
    }
  }, [runId]);

  const fetchRunDetails = async () => {
    try {
      setLoading(true);
      
      // Fetch run details
      const runResponse = await fetch(`http://localhost:8787/api/v1/runs/${runId}`);
      if (!runResponse.ok) throw new Error("Failed to fetch run details");
      const runData = await runResponse.json();
      setRun(runData);

      // Fetch case results
      const resultsResponse = await fetch(`http://localhost:8787/api/v1/runs/${runId}/results`);
      if (!resultsResponse.ok) throw new Error("Failed to fetch case results");
      const resultsData = await resultsResponse.json();
      setCaseResults(resultsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const styles = {
      pending: "bg-gray-100 text-gray-800",
      running: "bg-blue-100 text-blue-800",
      completed: "bg-green-100 text-green-800",
      failed: "bg-red-100 text-red-800",
      paused: "bg-yellow-100 text-yellow-800",
    };
    
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${styles[status as keyof typeof styles] || styles.pending}`}>
        {status}
      </span>
    );
  };

  const formatScore = (score: number) => {
    return `${(score * 100).toFixed(1)}%`;
  };

  const formatCost = (cost: number) => {
    return `$${cost.toFixed(4)}`;
  };

  const formatDate = (date: Date | undefined) => {
    if (!date) return "—";
    return date.toLocaleString();
  };

  const getScoreColor = (score: number) => {
    if (score >= 0.8) return "text-green-600";
    if (score >= 0.6) return "text-yellow-600";
    return "text-red-600";
  };

  if (loading) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          <p className="mt-2 text-gray-600">Loading run details...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <h2 className="text-red-800 font-medium">Error</h2>
          <p className="text-red-600">{error}</p>
          <button
            onClick={fetchRunDetails}
            className="mt-2 px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <div className="text-center">
          <h2 className="text-xl font-medium text-gray-600">Run not found</h2>
          <Link href="/runs" className="text-blue-600 hover:text-blue-800">
            ← Back to runs
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8">
      {/* Header */}
      <div className="mb-6">
        <Link href="/runs" className="text-blue-600 hover:text-blue-800 mb-2 inline-block">
          ← Back to runs
        </Link>
        <h1 className="text-2xl font-bold">Run Details</h1>
        <p className="text-gray-600 font-mono text-sm">{run.id}</p>
      </div>

      {/* Run Summary */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <h3 className="text-sm font-medium text-gray-500">Strategy</h3>
            <p className="text-lg font-semibold">{run.config.strategy}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Model</h3>
            <p className="text-lg font-semibold">{run.config.model}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Status</h3>
            <div className="mt-1">{getStatusBadge(run.status)}</div>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Progress</h3>
            <div className="flex items-center mt-1">
              <div className="flex-1 bg-gray-200 rounded-full h-2 mr-2">
                <div
                  className="bg-blue-600 h-2 rounded-full"
                  style={{
                    width: `${run.total_cases > 0 ? (run.completed_cases / run.total_cases) * 100 : 0}%`,
                  }}
                ></div>
              </div>
              <span className="text-sm font-medium">
                {run.completed_cases}/{run.total_cases}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6 pt-6 border-t">
          <div>
            <h3 className="text-sm font-medium text-gray-500">Started</h3>
            <p className="text-sm">{formatDate(run.started_at)}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Completed</h3>
            <p className="text-sm">{formatDate(run.completed_at)}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Total Cost</h3>
            <p className="text-sm font-semibold">{formatCost(run.total_cost_usd)}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium text-gray-500">Prompt Hash</h3>
            <p className="text-sm font-mono">{run.prompt_hash}</p>
          </div>
        </div>
      </div>

      {/* Metrics */}
      {run.status === "completed" && (
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4">Performance Metrics</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.overall_avg)}`}>
                {formatScore(run.aggregate_metrics.overall_avg)}
              </div>
              <div className="text-sm text-gray-500">Overall</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.chief_complaint_avg)}`}>
                {formatScore(run.aggregate_metrics.chief_complaint_avg)}
              </div>
              <div className="text-sm text-gray-500">Chief Complaint</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.vitals_avg)}`}>
                {formatScore(run.aggregate_metrics.vitals_avg)}
              </div>
              <div className="text-sm text-gray-500">Vitals</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.medications_f1_avg)}`}>
                {formatScore(run.aggregate_metrics.medications_f1_avg)}
              </div>
              <div className="text-sm text-gray-500">Medications F1</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.diagnoses_f1_avg)}`}>
                {formatScore(run.aggregate_metrics.diagnoses_f1_avg)}
              </div>
              <div className="text-sm text-gray-500">Diagnoses F1</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.plan_f1_avg)}`}>
                {formatScore(run.aggregate_metrics.plan_f1_avg)}
              </div>
              <div className="text-sm text-gray-500">Plan F1</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${getScoreColor(run.aggregate_metrics.follow_up_avg)}`}>
                {formatScore(run.aggregate_metrics.follow_up_avg)}
              </div>
              <div className="text-sm text-gray-500">Follow-up</div>
            </div>
            <div className="text-center">
              <div className={`text-2xl font-bold ${run.aggregate_metrics.hallucination_rate > 0.1 ? "text-red-600" : "text-green-600"}`}>
                {formatScore(run.aggregate_metrics.hallucination_rate)}
              </div>
              <div className="text-sm text-gray-500">Hallucination Rate</div>
            </div>
          </div>
        </div>
      )}

      {/* Case Results */}
      <div className="bg-white rounded-lg shadow">
        <div className="p-6 border-b">
          <h2 className="text-lg font-semibold">Case Results ({caseResults.length})</h2>
        </div>
        
        {caseResults.length === 0 ? (
          <div className="p-6 text-center text-gray-500">
            No case results available yet
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Case ID
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Overall Score
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Chief Complaint
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Vitals
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Meds F1
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Diagnoses F1
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Plan F1
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Follow-up
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Hallucinations
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {caseResults.map((caseResult) => (
                  <tr key={caseResult.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <Link
                        href={`/runs/${runId}/cases/${caseResult.case_id}` as any}
                        className="text-blue-600 hover:text-blue-900 font-mono text-sm"
                      >
                        {caseResult.case_id}
                      </Link>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`font-medium ${getScoreColor(caseResult.metrics.overall_score)}`}>
                        {formatScore(caseResult.metrics.overall_score)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.chief_complaint_score)}`}>
                        {formatScore(caseResult.metrics.chief_complaint_score)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.vitals_score)}`}>
                        {formatScore(caseResult.metrics.vitals_score)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.medications_f1)}`}>
                        {formatScore(caseResult.metrics.medications_f1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.diagnoses_f1)}`}>
                        {formatScore(caseResult.metrics.diagnoses_f1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.plan_f1)}`}>
                        {formatScore(caseResult.metrics.plan_f1)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm ${getScoreColor(caseResult.metrics.follow_up_score)}`}>
                        {formatScore(caseResult.metrics.follow_up_score)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {caseResult.hallucinations.count > 0 ? (
                        <span className="text-sm text-red-600 font-medium">
                          {caseResult.hallucinations.count}
                        </span>
                      ) : (
                        <span className="text-sm text-green-600">None</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
