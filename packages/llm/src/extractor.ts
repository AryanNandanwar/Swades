import Anthropic from "@anthropic-ai/sdk";
import { env } from "@test-evals/env/server";
import { ClinicalExtractionSchema } from "@test-evals/shared";
import type { ClinicalExtraction, TokenUsage, LLMAttempt } from "@test-evals/shared";
import type { PromptStrategy } from "./prompts";

export interface ExtractionOptions {
  strategy: PromptStrategy;
  transcript: string;
  examples?: Array<{ transcript: string; extraction: ClinicalExtraction }>;
  maxRetries?: number;
}

export interface ExtractionResult {
  extraction: ClinicalExtraction;
  attempts: LLMAttempt[];
  totalTokens: TokenUsage;
  totalCostUsd: number;
  totalDurationMs: number;
  promptHash: string;
}

export class ClinicalExtractor {
  private client: Anthropic;
  private model: string = "claude-haiku-4-5-20251001";

  constructor() {
    this.client = new Anthropic({
      apiKey: env.ANTHROPIC_API_KEY,
    });
  }

  async extract(options: ExtractionOptions): Promise<ExtractionResult> {
    const { strategy, transcript, examples = [], maxRetries = 3 } = options;
    
    const attempts: LLMAttempt[] = [];
    let totalTokens: TokenUsage = {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_write_input_tokens: 0,
    };
    let totalDurationMs = 0;
    let finalExtraction: ClinicalExtraction | null = null;

    let prompt = strategy.buildPrompt(transcript, examples);
    const promptHash = this.hashContent(prompt);

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const startTime = Date.now();
      
      try {
        const response = await this.client.messages.create({
          model: this.model,
          max_tokens: 4000,
          system: strategy.systemPrompt,
          messages: [{ role: "user", content: prompt }],
          tools: [
            {
              name: "extract_clinical_data",
              description: "Extract structured clinical information from transcript",
              input_schema: {
                type: "object",
                properties: {
                  chief_complaint: { type: "string" },
                  vitals: {
                    type: "object",
                    properties: {
                      bp: { type: ["string", "null"] },
                      hr: { type: ["integer", "null"] },
                      temp_f: { type: ["number", "null"] },
                      spo2: { type: ["integer", "null"] },
                    },
                    required: ["bp", "hr", "temp_f", "spo2"],
                  },
                  medications: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        name: { type: "string" },
                        dose: { type: ["string", "null"] },
                        frequency: { type: ["string", "null"] },
                        route: { type: ["string", "null"] },
                      },
                      required: ["name", "dose", "frequency", "route"],
                    },
                  },
                  diagnoses: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        description: { type: "string" },
                        icd10: { type: "string" },
                      },
                      required: ["description"],
                    },
                  },
                  plan: {
                    type: "array",
                    items: { type: "string" },
                  },
                  follow_up: {
                    type: "object",
                    properties: {
                      interval_days: { type: ["integer", "null"] },
                      reason: { type: ["string", "null"] },
                    },
                    required: ["interval_days", "reason"],
                  },
                },
                required: ["chief_complaint", "vitals", "medications", "diagnoses", "plan", "follow_up"],
              },
            },
          ],
          tool_choice: { type: "tool", name: "extract_clinical_data" },
        });

        const duration = Date.now() - startTime;
        totalDurationMs += duration;

        // Extract token usage
        const attemptTokens: TokenUsage = {
          input_tokens: response.usage.input_tokens,
          output_tokens: response.usage.output_tokens,
          cache_read_input_tokens: response.usage.cache_read_input_tokens || 0,
          cache_write_input_tokens: 0, // This property doesn't exist in current Anthropic API
        };

        totalTokens = {
          input_tokens: totalTokens.input_tokens + attemptTokens.input_tokens,
          output_tokens: totalTokens.output_tokens + attemptTokens.output_tokens,
          cache_read_input_tokens: totalTokens.cache_read_input_tokens + attemptTokens.cache_read_input_tokens,
          cache_write_input_tokens: totalTokens.cache_write_input_tokens + attemptTokens.cache_write_input_tokens,
        };

        // Parse tool use response
        const toolUse = response.content.find((block) => block.type === "tool_use");
        if (toolUse && toolUse.type === "tool_use") {
          const extraction = toolUse.input as ClinicalExtraction;
          
          // Validate against schema
          const validationResult = ClinicalExtractionSchema.safeParse(extraction);
          
          if (validationResult.success) {
            finalExtraction = validationResult.data;
            
            attempts.push({
              attempt_number: attempt,
              prompt,
              response: JSON.stringify(response),
              parsed_prediction: finalExtraction,
              tokens_used: attemptTokens,
              duration_ms: duration,
              success: true,
            });
            
            break; // Success, exit retry loop
          } else {
            // Schema validation failed, prepare for retry
            const validationErrors = validationResult.error.issues.map(
              (e: any) => `${e.path.join(".")}: ${e.message}`
            );
            
            attempts.push({
              attempt_number: attempt,
              prompt,
              response: JSON.stringify(response),
              parsed_prediction: extraction,
              validation_errors: validationErrors,
              tokens_used: attemptTokens,
              duration_ms: duration,
              success: false,
            });

            if (attempt === maxRetries) {
              throw new Error(`Schema validation failed after ${maxRetries} attempts: ${validationErrors.join(", ")}`);
            }

            // Update prompt to include validation feedback for retry
            prompt += `\n\nPrevious attempt failed validation with these errors:\n${validationErrors.join("\n")}\n\nPlease correct these issues and try again.`;
          }
        } else {
          throw new Error("No tool use response found");
        }
      } catch (error) {
        const duration = Date.now() - startTime;
        totalDurationMs += duration;
        
        attempts.push({
          attempt_number: attempt,
          prompt,
          response: error instanceof Error ? error.message : String(error),
          tokens_used: {
            input_tokens: 0,
            output_tokens: 0,
            cache_read_input_tokens: 0,
            cache_write_input_tokens: 0,
          },
          duration_ms: duration,
          success: false,
        });

        if (attempt === maxRetries) {
          throw error;
        }
      }
    }

    if (!finalExtraction) {
      throw new Error("Failed to extract valid clinical data");
    }

    const totalCostUsd = this.calculateCost(totalTokens);

    return {
      extraction: finalExtraction,
      attempts,
      totalTokens,
      totalCostUsd,
      totalDurationMs,
      promptHash,
    };
  }

  private hashContent(content: string): string {
    // Simple hash for content identification
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(16);
  }

  private calculateCost(tokens: TokenUsage): number {
    // Haiku 4.5 pricing (approximate, may need updating)
    const inputCostPer1M = 0.00025; // $0.25 per 1M input tokens
    const outputCostPer1M = 0.00125; // $1.25 per 1M output tokens
    const cacheReadCostPer1M = 0.000025; // $0.025 per 1M cache read tokens
    
    return (
      (tokens.input_tokens * inputCostPer1M) / 1_000_000 +
      (tokens.output_tokens * outputCostPer1M) / 1_000_000 +
      (tokens.cache_read_input_tokens * cacheReadCostPer1M) / 1_000_000
    );
  }
}
