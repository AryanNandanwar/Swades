import type { ClinicalExtraction } from "@test-evals/shared";

export interface PromptStrategy {
  name: string;
  buildPrompt: (transcript: string, examples?: Array<{ transcript: string; extraction: ClinicalExtraction }>) => string;
  systemPrompt: string;
}

// Zero-shot strategy - direct extraction without examples
export const zeroShotStrategy: PromptStrategy = {
  name: "zero_shot",
  systemPrompt: `You are a medical documentation specialist extracting structured information from doctor-patient encounter transcripts.

Extract the following fields from the transcript and return them as a JSON object:
- chief_complaint: The patient's primary reason for visit (brief summary)
- vitals: Object with bp, hr, temp_f, spo2 (use null if not mentioned)
- medications: Array of medications with name, dose, frequency, route
- diagnoses: Array of diagnoses with description and optional icd10 code
- plan: Array of plan items as concise statements
- follow_up: Object with interval_days (number or null) and reason (string or null)

Follow the JSON schema exactly. All required fields must be present. Use null for missing vitals or follow-up information. Do not hallucinate values not supported by the transcript text.`,

  buildPrompt: (transcript: string) => {
    return `Transcript:
${transcript}

Extract the structured clinical information from this transcript.`;
  }
};

// Few-shot strategy - with examples
export const fewShotStrategy: PromptStrategy = {
  name: "few_shot",
  systemPrompt: zeroShotStrategy.systemPrompt,

  buildPrompt: (transcript: string, examples = []) => {
    let prompt = "Here are some examples of extracting structured clinical information from transcripts:\n\n";
    
    examples.forEach((example, index) => {
      prompt += `Example ${index + 1}:
Transcript:
${example.transcript}

Extraction:
${JSON.stringify(example.extraction, null, 2)}

`;
    });

    prompt += `Now extract the structured information from this transcript:
Transcript:
${transcript}

Extraction:`;

    return prompt;
  }
};

// Chain-of-thought strategy - step-by-step reasoning
export const cotStrategy: PromptStrategy = {
  name: "cot",
  systemPrompt: `You are a medical documentation specialist extracting structured information from doctor-patient encounter transcripts.

Think step-by-step about what information to extract:

1. Chief Complaint: What is the main reason the patient came in?
2. Vitals: What vital signs were measured or mentioned?
3. Medications: What medications were discussed, prescribed, or mentioned?
4. Diagnoses: What diagnoses were made or suspected?
5. Plan: What actions or follow-up items were discussed?
6. Follow-up: When and why should the patient return?

Then provide the final JSON extraction following the exact schema. Use null for missing information. Do not hallucinate values not supported by the transcript text.`,

  buildPrompt: (transcript: string) => {
    return `Transcript:
${transcript}

Think step-by-step about extracting the structured clinical information, then provide the final JSON extraction:

Step 1 - Chief Complaint Analysis:
Step 2 - Vitals Extraction:
Step 3 - Medications Identification:
Step 4 - Diagnoses Determination:
Step 5 - Plan Items:
Step 6 - Follow-up Arrangement:

Final JSON Extraction:`;
  }
};

export const promptStrategies = {
  zero_shot: zeroShotStrategy,
  few_shot: fewShotStrategy,
  cot: cotStrategy,
} as const;
