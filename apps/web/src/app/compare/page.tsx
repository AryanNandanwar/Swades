"use client";

import { useEffect, useState } from "react";
import type { Run, RunComparison } from "@test-evals/shared";

export default function ComparePage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [selectedRun1, setSelectedRun1] = useState<string>("");
  const [selectedRun2, setSelectedRun2] = useState<string>("");
  const [comparison, setComparison] = useState<RunComparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRuns();
  }, []);

  const fetchRuns = async () => {
    try {
      const response = await fetch("http://localhost:8787/api/v1/runs");
      if (!response.ok) throw new Error("Failed to fetch runs");
      
      const data = await response.json();
      setRuns(data.runs.filter((run: Run) => run.status === "completed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const compareRuns = async () => {
    if (!selectedRun1 || !selectedRun2 || selectedRun1 === selectedRun2) {
      setError("Please select two different runs to compare");
      return;
    }

    try {
      setLoading(true);
      setError(null);
      
      const response = await fetch(`http://localhost:8787/api/v1/runs/${selectedRun1}/compare/${selectedRun2}`);
      if (!response.ok) throw new Error("Failed to compare runs");
      
      const data: RunComparison = await response.json();
      setComparison(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const formatScore = (score: number) => {
    return `${(score * 100).toFixed(1)}%`;
  };

  const formatDelta = (delta: number) => {
    const sign = delta >= 0 ? "+" : "";
    return `${sign}${(delta * 100).toFixed(1)}%`;
  };

  const getWinnerIcon = (winner: string) => {
    switch (winner) {
      case "run1": return "🏆";
      case "run2": return "🥈";
      default: return "➖";
    }
  };

  const getSignificanceColor = (significance: string) => {
    switch (significance) {
      case "high": return "text-red-600 font-bold";
      case "medium": return "text-yellow-600 font-medium";
      default: return "text-gray-600";
    }
  };

  const completedRuns = runs.filter(run => run.status === "completed");

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold mb-6">Compare Evaluation Runs</h1>

      {/* Run Selection */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Select Runs to Compare</h2>
        
        {completedRuns.length < 2 ? (
          <div className="text-center py-8">
            <div className="text-gray-400 text-6xl mb-4">📊</div>
            <h3 className="text-xl font-medium text-gray-600 mb-2">Need at least 2 completed runs</h3>
            <p className="text-gray-500">Complete more evaluation runs to compare their performance.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  First Run
                </label>
                <select
                  value={selectedRun1}
                  onChange={(e) => setSelectedRun1(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Select a run...</option>
                  {completedRuns.map((run) => (
                    <option key={run.id} value={run.id}>
                      {run.config.strategy} - {run.id.slice(0, 8)}... ({formatScore(run.aggregate_metrics.overall_avg)})
                    </option>
                  ))}
                </select>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Second Run
                </label>
                <select
                  value={selectedRun2}
                  onChange={(e) => setSelectedRun2(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Select a run...</option>
                  {completedRuns.map((run) => (
                    <option key={run.id} value={run.id}>
                      {run.config.strategy} - {run.id.slice(0, 8)}... ({formatScore(run.aggregate_metrics.overall_avg)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              onClick={compareRuns}
              disabled={!selectedRun1 || !selectedRun2 || selectedRun1 === selectedRun2 || loading}
              className="w-full md:w-auto px-6 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              {loading ? "Comparing..." : "Compare Runs"}
            </button>
          </>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          <h3 className="text-red-800 font-medium">Error</h3>
          <p className="text-red-600">{error}</p>
        </div>
      )}

      {/* Comparison Results */}
      {comparison && (
        <div className="space-y-6">
          {/* Overall Winner */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="text-center">
              <h2 className="text-lg font-semibold mb-4">Overall Winner</h2>
              <div className="text-4xl mb-2">
                {comparison.overall_winner === "run1" ? "🏆 Run 1" : 
                 comparison.overall_winner === "run2" ? "🥈 Run 2" : "🤝 Tie"}
              </div>
              <p className="text-gray-600">
                {comparison.overall_winner === "run1" ? comparison.run1.config.strategy :
                 comparison.overall_winner === "run2" ? comparison.run2.config.strategy :
                 "Both strategies performed equally"}
              </p>
            </div>
          </div>

          {/* Field-by-Field Comparison */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Field-by-Field Performance</h2>
            
            <div className="space-y-4">
              {comparison.field_deltas.map((delta: any, index: number) => (
                <div key={index} className="border-b pb-4 last:border-b-0">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center">
                      <span className="text-lg mr-2">{getWinnerIcon(delta.winner)}</span>
                      <span className="font-medium">{delta.field.replace("_avg", "").replace(/_/g, " ").toUpperCase()}</span>
                    </div>
                    <span className={`text-sm ${getSignificanceColor(delta.significance)}`}>
                      {delta.significance.toUpperCase()} IMPACT
                    </span>
                  </div>
                  
                  <div className="grid grid-cols-3 gap-4 items-center">
                    <div className="text-center">
                      <div className="text-lg font-semibold text-blue-600">
                        {formatScore(delta.run1_value)}
                      </div>
                      <div className="text-sm text-gray-500">Run 1</div>
                      <div className="text-xs text-gray-400">{comparison.run1.config.strategy}</div>
                    </div>
                    
                    <div className="text-center">
                      <div className={`text-lg font-medium ${
                        delta.delta > 0 ? "text-green-600" : 
                        delta.delta < 0 ? "text-red-600" : "text-gray-600"
                      }`}>
                        {formatDelta(delta.delta)}
                      </div>
                      <div className="text-sm text-gray-500">Delta</div>
                    </div>
                    
                    <div className="text-center">
                      <div className="text-lg font-semibold text-purple-600">
                        {formatScore(delta.run2_value)}
                      </div>
                      <div className="text-sm text-gray-500">Run 2</div>
                      <div className="text-xs text-gray-400">{comparison.run2.config.strategy}</div>
                    </div>
                  </div>
                  
                  {/* Visual comparison bar */}
                  <div className="mt-2">
                    <div className="flex h-4 bg-gray-200 rounded-full overflow-hidden">
                      <div
                        className="bg-blue-600"
                        style={{ width: `${delta.run1_value * 100}%` }}
                      ></div>
                      <div
                        className="bg-purple-600"
                        style={{ width: `${delta.run2_value * 100}%` }}
                      ></div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Summary Stats */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Run 1 Summary */}
            <div className="bg-white rounded-lg shadow p-6">
              <h3 className="text-lg font-semibold mb-4 text-blue-600">Run 1 Summary</h3>
              <div className="space-y-3">
                <div>
                  <span className="text-sm text-gray-500">Strategy:</span>
                  <span className="ml-2 font-medium">{comparison.run1.config.strategy}</span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Model:</span>
                  <span className="ml-2 font-medium">{comparison.run1.config.model}</span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Overall Score:</span>
                  <span className="ml-2 font-bold text-blue-600">
                    {formatScore(comparison.run1.aggregate_metrics.overall_avg)}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Total Cost:</span>
                  <span className="ml-2 font-medium">
                    ${comparison.run1.total_cost_usd.toFixed(4)}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Cases:</span>
                  <span className="ml-2 font-medium">
                    {comparison.run1.completed_cases}/{comparison.run1.total_cases}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Hallucination Rate:</span>
                  <span className="ml-2 font-medium">
                    {formatScore(comparison.run1.aggregate_metrics.hallucination_rate)}
                  </span>
                </div>
              </div>
            </div>

            {/* Run 2 Summary */}
            <div className="bg-white rounded-lg shadow p-6">
              <h3 className="text-lg font-semibold mb-4 text-purple-600">Run 2 Summary</h3>
              <div className="space-y-3">
                <div>
                  <span className="text-sm text-gray-500">Strategy:</span>
                  <span className="ml-2 font-medium">{comparison.run2.config.strategy}</span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Model:</span>
                  <span className="ml-2 font-medium">{comparison.run2.config.model}</span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Overall Score:</span>
                  <span className="ml-2 font-bold text-purple-600">
                    {formatScore(comparison.run2.aggregate_metrics.overall_avg)}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Total Cost:</span>
                  <span className="ml-2 font-medium">
                    ${comparison.run2.total_cost_usd.toFixed(4)}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Cases:</span>
                  <span className="ml-2 font-medium">
                    {comparison.run2.completed_cases}/{comparison.run2.total_cases}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Hallucination Rate:</span>
                  <span className="ml-2 font-medium">
                    {formatScore(comparison.run2.aggregate_metrics.hallucination_rate)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
