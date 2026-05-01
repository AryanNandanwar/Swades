import { describe, it, expect } from "bun:test";
import { EvaluationService } from "../evaluate.service";
import type { ClinicalExtraction } from "@test-evals/shared";

describe("EvaluationService", () => {
  const evaluator = new EvaluationService();
  const sampleTranscript = `
    Doctor: Hi Sarah, what brings you in today?
    Patient: I've had a headache for three days and my temperature is 100.5.
    Doctor: Let me check your vitals. BP 120/80, HR 75, SpO2 98%.
    Doctor: You have a viral infection. I'll prescribe ibuprofen 400 mg every 6 hours.
    Patient: When should I follow up?
    Doctor: Come back in 7 days if not better.
  `;

  const sampleGold: ClinicalExtraction = {
    chief_complaint: "headache for three days and fever",
    vitals: {
      bp: "120/80",
      hr: 75,
      temp_f: 100.5,
      spo2: 98,
    },
    medications: [
      {
        name: "ibuprofen",
        dose: "400 mg",
        frequency: "every 6 hours",
        route: "PO",
      },
    ],
    diagnoses: [
      {
        description: "viral infection",
        icd10: "J06.9",
      },
    ],
    plan: [
      "prescribe ibuprofen 400 mg every 6 hours",
      "monitor symptoms",
    ],
    follow_up: {
      interval_days: 7,
      reason: "if not better",
    },
  };

  describe("evaluateCase", () => {
    it("should calculate perfect scores for identical predictions", () => {
      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, sampleGold);
      
      expect(result.metrics.chief_complaint_score).toBe(1);
      expect(result.metrics.vitals_score).toBe(1);
      expect(result.metrics.medications_f1).toBe(1);
      expect(result.metrics.diagnoses_f1).toBe(1);
      expect(result.metrics.plan_f1).toBe(1);
      expect(result.metrics.follow_up_score).toBe(1);
      expect(result.metrics.overall_score).toBe(1);
      expect(result.hallucinations.count).toBe(0);
    });

    it("should handle fuzzy string matching for chief complaint", () => {
      const prediction = {
        ...sampleGold,
        chief_complaint: "headache and fever for three days",
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      
      expect(result.metrics.chief_complaint_score).toBeGreaterThan(0.8);
      expect(result.metrics.chief_complaint_score).toBeLessThan(1);
    });

    it("should calculate vitals score with tolerance", () => {
      const prediction = {
        ...sampleGold,
        vitals: {
          bp: "120/80", // exact match
          hr: 75, // exact match
          temp_f: 100.6, // within tolerance (±0.2°F)
          spo2: 98, // exact match
        },
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      expect(result.metrics.vitals_score).toBe(1);

      // Test outside tolerance
      const prediction2 = {
        ...sampleGold,
        vitals: {
          ...sampleGold.vitals,
          temp_f: 100.8, // outside tolerance
        },
      };

      const result2 = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction2);
      expect(result2.metrics.vitals_score).toBeLessThan(1);
    });

    it("should calculate set-based F1 for medications", () => {
      const prediction = {
        ...sampleGold,
        medications: [
          {
            name: "ibuprofen", // fuzzy match
            dose: "400mg", // normalized match
            frequency: "q6h", // normalized match
            route: "oral", // different but acceptable
          },
          {
            name: "acetaminophen", // hallucination
            dose: "500 mg",
            frequency: "every 4 hours",
            route: "PO",
          },
        ],
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      
      expect(result.metrics.medications_f1).toBeGreaterThan(0);
      expect(result.metrics.medications_f1).toBeLessThan(1);
      expect(result.hallucinations.count).toBeGreaterThan(0);
    });

    it("should detect hallucinations properly", () => {
      const prediction = {
        ...sampleGold,
        medications: [
          ...sampleGold.medications,
          {
            name: "amoxicillin", // not in transcript
            dose: "500 mg",
            frequency: "twice daily",
            route: "PO",
          },
        ],
        diagnoses: [
          ...sampleGold.diagnoses,
          {
            description: "bacterial pneumonia", // not in transcript
          },
        ],
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      
      expect(result.hallucinations.count).toBe(2);
      expect(result.hallucinations.fields).toContain("medications[1].name");
      expect(result.hallucinations.fields).toContain("diagnoses[1].description");
    });

    it("should calculate set-based F1 for diagnoses with ICD10 bonus", () => {
      const prediction = {
        ...sampleGold,
        diagnoses: [
          {
            description: "viral infection", // fuzzy match
            icd10: "J06.9", // exact match - bonus
          },
        ],
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      expect(result.metrics.diagnoses_f1).toBe(1);

      // Test without ICD10
      const prediction2 = {
        ...sampleGold,
        diagnoses: [
          {
            description: "viral infection", // fuzzy match
          },
        ],
      };

      const result2 = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction2);
      expect(result2.metrics.diagnoses_f1).toBe(1); // Still perfect without ICD10
    });

    it("should handle empty arrays correctly", () => {
      const emptyGold: ClinicalExtraction = {
        chief_complaint: "routine check",
        vitals: { bp: null, hr: null, temp_f: null, spo2: null },
        medications: [],
        diagnoses: [],
        plan: [],
        follow_up: { interval_days: null, reason: null },
      };

      const emptyPrediction = { ...emptyGold };

      const result = evaluator.evaluateCase("routine check visit", emptyGold, emptyPrediction);
      
      expect(result.metrics.medications_f1).toBe(1);
      expect(result.metrics.diagnoses_f1).toBe(1);
      expect(result.metrics.plan_f1).toBe(1);
    });

    it("should calculate overall score as weighted average", () => {
      const prediction = {
        ...sampleGold,
        chief_complaint: "headache", // partial match
        vitals: {
          bp: "120/80",
          hr: 75,
          temp_f: 100.5,
          spo2: 98,
        },
        medications: sampleGold.medications,
        diagnoses: sampleGold.diagnoses,
        plan: sampleGold.plan,
        follow_up: sampleGold.follow_up,
      };

      const result = evaluator.evaluateCase(sampleTranscript, sampleGold, prediction);
      
      // Verify overall score is within expected range
      expect(result.metrics.overall_score).toBeGreaterThan(0);
      expect(result.metrics.overall_score).toBeLessThanOrEqual(1);
      
      // Verify it's a weighted average
      const expectedWeighted = (
        result.metrics.chief_complaint_score * 0.15 +
        result.metrics.vitals_score * 0.15 +
        result.metrics.medications_f1 * 0.20 +
        result.metrics.diagnoses_f1 * 0.20 +
        result.metrics.plan_f1 * 0.15 +
        result.metrics.follow_up_score * 0.15
      );
      
      expect(Math.abs(result.metrics.overall_score - expectedWeighted)).toBeLessThan(0.001);
    });
  });
});
