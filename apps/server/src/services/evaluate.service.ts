import type { ClinicalExtraction, CaseMetrics, HallucinationReport, Medication, Diagnosis } from "@test-evals/shared";

export class EvaluationService {
  /**
   * Calculate comprehensive metrics for a single case
   */
  evaluateCase(
    transcript: string,
    gold: ClinicalExtraction,
    prediction: ClinicalExtraction
  ): { metrics: CaseMetrics; hallucinations: HallucinationReport } {
    const hallucinations = this.detectHallucinations(transcript, prediction);
    
    const metrics: CaseMetrics = {
      chief_complaint_score: this.evaluateChiefComplaint(gold.chief_complaint, prediction.chief_complaint),
      vitals_score: this.evaluateVitals(gold.vitals, prediction.vitals),
      medications_f1: this.evaluateMedications(gold.medications, prediction.medications),
      diagnoses_f1: this.evaluateDiagnoses(gold.diagnoses, prediction.diagnoses),
      plan_f1: this.evaluatePlan(gold.plan, prediction.plan),
      follow_up_score: this.evaluateFollowUp(gold.follow_up, prediction.follow_up),
      overall_score: 0, // Will be calculated below
    };

    // Calculate overall score as weighted average
    metrics.overall_score = (
      metrics.chief_complaint_score * 0.15 +
      metrics.vitals_score * 0.15 +
      metrics.medications_f1 * 0.20 +
      metrics.diagnoses_f1 * 0.20 +
      metrics.plan_f1 * 0.15 +
      metrics.follow_up_score * 0.15
    );

    return { metrics, hallucinations };
  }

  /**
   * Fuzzy string matching for chief complaint
   */
  private evaluateChiefComplaint(gold: string, prediction: string): number {
    const normalizedGold = this.normalizeText(gold);
    const normalizedPrediction = this.normalizeText(prediction);
    
    return this.tokenSetRatio(normalizedGold, normalizedPrediction);
  }

  /**
   * Exact match with tolerance for vitals
   */
  private evaluateVitals(gold: ClinicalExtraction["vitals"], prediction: ClinicalExtraction["vitals"]): number {
    const scores = [];
    
    // Blood pressure - exact match
    scores.push(gold.bp === prediction.bp ? 1 : 0);
    
    // Heart rate - exact match
    scores.push(gold.hr === prediction.hr ? 1 : 0);
    
    // Temperature - tolerance of ±0.2°F
    if (gold.temp_f === null && prediction.temp_f === null) {
      scores.push(1);
    } else if (gold.temp_f !== null && prediction.temp_f !== null) {
      scores.push(Math.abs(gold.temp_f - prediction.temp_f) <= 0.2 ? 1 : 0);
    } else {
      scores.push(0);
    }
    
    // SpO2 - exact match
    scores.push(gold.spo2 === prediction.spo2 ? 1 : 0);
    
    return scores.reduce((a, b) => a + b, 0) / scores.length;
  }

  /**
   * Set-based F1 for medications with fuzzy name matching
   */
  private evaluateMedications(gold: Medication[], prediction: Medication[]): number {
    if (gold.length === 0 && prediction.length === 0) return 1;
    if (gold.length === 0 || prediction.length === 0) return 0;

    const matches = this.findMedicationMatches(gold, prediction);
    const truePositives = matches.length;
    const falsePositives = prediction.length - truePositives;
    const falseNegatives = gold.length - truePositives;

    const precision = truePositives / (truePositives + falsePositives);
    const recall = truePositives / (truePositives + falseNegatives);
    
    return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  }

  /**
   * Set-based F1 for diagnoses with fuzzy description matching
   */
  private evaluateDiagnoses(gold: Diagnosis[], prediction: Diagnosis[]): number {
    if (gold.length === 0 && prediction.length === 0) return 1;
    if (gold.length === 0 || prediction.length === 0) return 0;

    const matches = this.findDiagnosisMatches(gold, prediction);
    const truePositives = matches.length;
    const falsePositives = prediction.length - truePositives;
    const falseNegatives = gold.length - truePositives;

    const precision = truePositives / (truePositives + falsePositives);
    const recall = truePositives / (truePositives + falseNegatives);
    
    return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  }

  /**
   * Set-based F1 for plan items with fuzzy matching
   */
  private evaluatePlan(gold: string[], prediction: string[]): number {
    if (gold.length === 0 && prediction.length === 0) return 1;
    if (gold.length === 0 || prediction.length === 0) return 0;

    const matches = this.findPlanMatches(gold, prediction);
    const truePositives = matches.length;
    const falsePositives = prediction.length - truePositives;
    const falseNegatives = gold.length - truePositives;

    const precision = truePositives / (truePositives + falsePositives);
    const recall = truePositives / (truePositives + falseNegatives);
    
    return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  }

  /**
   * Follow-up evaluation: exact interval + fuzzy reason
   */
  private evaluateFollowUp(gold: ClinicalExtraction["follow_up"], prediction: ClinicalExtraction["follow_up"]): number {
    const intervalScore = gold.interval_days === prediction.interval_days ? 1 : 0;
    const reasonScore = this.evaluateFollowUpReason(gold.reason, prediction.reason);
    
    return (intervalScore + reasonScore) / 2;
  }

  private evaluateFollowUpReason(gold: string | null, prediction: string | null): number {
    if (gold === null && prediction === null) return 1;
    if (gold === null || prediction === null) return 0;
    
    const normalizedGold = this.normalizeText(gold);
    const normalizedPrediction = this.normalizeText(prediction);
    
    return this.tokenSetRatio(normalizedGold, normalizedPrediction);
  }

  /**
   * Detect hallucinations by checking if predicted values are grounded in transcript
   */
  private detectHallucinations(transcript: string, prediction: ClinicalExtraction): HallucinationReport {
    const normalizedTranscript = this.normalizeText(transcript);
    const hallucinations: HallucinationReport = {
      count: 0,
      fields: [],
      details: [],
    };

    // Check chief complaint
    const ccScore = this.isGrounded(prediction.chief_complaint, normalizedTranscript);
    if (ccScore < 0.5) {
      hallucinations.count++;
      hallucinations.fields.push("chief_complaint");
      hallucinations.details.push({
        field: "chief_complaint",
        value: prediction.chief_complaint,
        grounding_score: ccScore,
      });
    }

    // Check medications
    prediction.medications.forEach((med, index) => {
      const nameScore = this.isGrounded(med.name, normalizedTranscript);
      if (nameScore < 0.5) {
        hallucinations.count++;
        hallucinations.fields.push(`medications[${index}].name`);
        hallucinations.details.push({
          field: `medications[${index}].name`,
          value: med.name,
          grounding_score: nameScore,
        });
      }
    });

    // Check diagnoses
    prediction.diagnoses.forEach((diag, index) => {
      const descScore = this.isGrounded(diag.description, normalizedTranscript);
      if (descScore < 0.5) {
        hallucinations.count++;
        hallucinations.fields.push(`diagnoses[${index}].description`);
        hallucinations.details.push({
          field: `diagnoses[${index}].description`,
          value: diag.description,
          grounding_score: descScore,
        });
      }
    });

    // Check plan items
    prediction.plan.forEach((item, index) => {
      const itemScore = this.isGrounded(item, normalizedTranscript);
      if (itemScore < 0.5) {
        hallucinations.count++;
        hallucinations.fields.push(`plan[${index}]`);
        hallucinations.details.push({
          field: `plan[${index}]`,
          value: item,
          grounding_score: itemScore,
        });
      }
    });

    return hallucinations;
  }

  /**
   * Check if a string is grounded in the transcript
   */
  private isGrounded(value: string, transcript: string): number {
    const normalizedValue = this.normalizeText(value);
    
    // Direct substring match
    if (transcript.includes(normalizedValue)) {
      return 1.0;
    }
    
    // Token-based matching
    const valueTokens = normalizedValue.split(/\s+/).filter(t => t.length > 2);
    const transcriptTokens = transcript.split(/\s+/);
    
    if (valueTokens.length === 0) return 0;
    
    let matchedTokens = 0;
    for (const token of valueTokens) {
      if (transcriptTokens.some(tToken => this.fuzzyMatch(tToken, token) > 0.8)) {
        matchedTokens++;
      }
    }
    
    return matchedTokens / valueTokens.length;
  }

  /**
   * Find medication matches with fuzzy name matching and exact dose/frequency matching
   */
  private findMedicationMatches(gold: Medication[], prediction: Medication[]): Array<{ gold: Medication; pred: Medication }> {
    const matches: Array<{ gold: Medication; pred: Medication }> = [];
    const usedPred = new Set<number>();

    for (const goldMed of gold) {
      for (let i = 0; i < prediction.length; i++) {
        if (usedPred.has(i)) continue;
        
        const predMed = prediction[i];
        if (!predMed) continue;
        
        // Fuzzy name matching
        const nameScore = this.fuzzyMatch(
          this.normalizeText(goldMed.name),
          this.normalizeText(predMed?.name || '')
        );
        
        if (nameScore < 0.8) continue;
        
        // Exact dose matching (with normalization)
        const doseMatch = this.normalizeMedicationDetail(goldMed.dose) === 
                         this.normalizeMedicationDetail(predMed?.dose || '');
        
        // Exact frequency matching (with normalization)
        const freqMatch = this.normalizeMedicationDetail(goldMed.frequency) === 
                        this.normalizeMedicationDetail(predMed?.frequency || '');
        
        if (doseMatch && freqMatch && predMed) {
          matches.push({ gold: goldMed, pred: predMed });
          usedPred.add(i);
          break;
        }
      }
    }
    
    return matches;
  }

  /**
   * Find diagnosis matches with fuzzy description matching
   */
  private findDiagnosisMatches(gold: Diagnosis[], prediction: Diagnosis[]): Array<{ gold: Diagnosis; pred: Diagnosis }> {
    const matches: Array<{ gold: Diagnosis; pred: Diagnosis }> = [];
    const usedPred = new Set<number>();

    for (const goldDiag of gold) {
      for (let i = 0; i < prediction.length; i++) {
        if (usedPred.has(i)) continue;
        
        const predDiag = prediction[i];
        if (!predDiag) continue;
        
        const descScore = this.fuzzyMatch(
          this.normalizeText(goldDiag.description),
          this.normalizeText(predDiag?.description || '')
        );
        
        if (descScore > 0.8 && predDiag) {
          matches.push({ gold: goldDiag, pred: predDiag });
          usedPred.add(i);
          break;
        }
      }
    }
    
    return matches;
  }

  /**
   * Find plan matches with fuzzy matching
   */
  private findPlanMatches(gold: string[], prediction: string[]): Array<{ gold: string; pred: string }> {
    const matches: Array<{ gold: string; pred: string }> = [];
    const usedPred = new Set<number>();

    for (const goldItem of gold) {
      for (let i = 0; i < prediction.length; i++) {
        if (usedPred.has(i)) continue;
        
        const predItem = prediction[i];
        if (!predItem) continue;
        
        const score = this.fuzzyMatch(
          this.normalizeText(goldItem),
          this.normalizeText(predItem || '')
        );
        
        if (score > 0.8 && predItem) {
          matches.push({ gold: goldItem, pred: predItem });
          usedPred.add(i);
          break;
        }
      }
    }
    
    return matches;
  }

  /**
   * Normalize medication details (dose, frequency)
   */
  private normalizeMedicationDetail(detail: string | null): string {
    if (!detail) return "";
    return detail.toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[.,]/g, "")
      .replace(/twicedaily|bid|2xday/g, "twicedaily")
      .replace(/oncedaily|qd|1xday/g, "oncedaily")
      .replace(/thricedaily|tid|3xday/g, "thricedaily");
  }

  /**
   * Normalize text for comparison
   */
  private normalizeText(text: string): string {
    return text.toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Token set ratio for fuzzy string matching
   */
  private tokenSetRatio(str1: string, str2: string): number {
    const tokens1 = new Set(str1.split(/\s+/).filter(t => t.length > 0));
    const tokens2 = new Set(str2.split(/\s+/).filter(t => t.length > 0));
    
    if (tokens1.size === 0 && tokens2.size === 0) return 1;
    if (tokens1.size === 0 || tokens2.size === 0) return 0;
    
    const intersection = new Set([...tokens1].filter(x => tokens2.has(x)));
    const union = new Set([...tokens1, ...tokens2]);
    
    return intersection.size / union.size;
  }

  /**
   * Simple fuzzy matching using Levenshtein distance
   */
  private fuzzyMatch(str1: string, str2: string): number {
    const distance = this.levenshteinDistance(str1, str2);
    const maxLength = Math.max(str1.length, str2.length);
    
    return maxLength === 0 ? 1 : 1 - distance / maxLength;
  }

  /**
   * Calculate Levenshtein distance
   */
  private levenshteinDistance(str1: string, str2: string): number {
    const matrix: number[][] = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
    
    for (let i = 0; i <= str1.length; i++) matrix[0]![i] = i;
    for (let j = 0; j <= str2.length; j++) matrix[j]![0] = j;
    
    for (let j = 1; j <= str2.length; j++) {
      for (let i = 1; i <= str1.length; i++) {
        const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
        matrix[j]![i] = Math.min(
          (matrix[j]![i - 1] || 0) + 1, // deletion
          (matrix[j - 1]![i] || 0) + 1, // insertion
          (matrix[j - 1]![i - 1] || 0) + indicator // substitution
        );
      }
    }
    
    return matrix[str2.length]![str1.length]!;
  }
}
