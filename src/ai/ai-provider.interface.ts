/**
 * Extension point for future AI providers. The default implementation in this
 * codebase deliberately returns NOT_IMPLEMENTED and makes no network calls.
 */
export interface LeadScoringInput {
  leadId: string;
  tenantId: string;
  fields: Record<string, unknown>;
}

export interface SummarizationInput {
  tenantId: string;
  customerId: string;
  interactions: string[];
}

export interface RecommendationInput {
  tenantId: string;
  entityType: string;
  entityId: string;
}

export interface AiProvider {
  readonly name: string;
  scoreLead(input: LeadScoringInput): Promise<{ score: number; rationale: string }>;
  summarizeInteractions(input: SummarizationInput): Promise<{ summary: string }>;
  recommendNextAction(input: RecommendationInput): Promise<{ recommendation: string }>;
}
