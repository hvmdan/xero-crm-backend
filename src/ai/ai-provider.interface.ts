/**
 * Extension point for AI providers.
 *
 * The bundled implementation is deterministic and performs no network calls, so
 * all three capabilities work without external credentials. A real provider can
 * be dropped in later without changing callers.
 */

export interface LeadScoringInput {
  leadId: string;
  tenantId: string;
  fields: {
    hasEmail: boolean;
    hasPhone: boolean;
    hasCompany: boolean;
    seniorTitle: boolean;
    source: string;
    status: string;
    activityCount: number;
    openTaskCount: number;
    noteCount: number;
  };
}

export interface LeadScoringFactor {
  label: string;
  points: number;
}

export interface LeadScoringResult {
  score: number;
  rationale: string;
  factors: LeadScoringFactor[];
}

export interface SummarizationInput {
  tenantId: string;
  customerId: string;
  interactions: string[];
}

export interface SummarizationResult {
  summary: string;
  highlights: string[];
}

export type RecommendationPriority = 'HIGH' | 'MEDIUM' | 'LOW';

export interface Recommendation {
  action: string;
  reason: string;
  priority: RecommendationPriority;
}

export interface RecommendationInput {
  tenantId: string;
  entityType: string;
  entityId: string;
  signals: Record<string, unknown>;
}

export interface RecommendationResult {
  recommendations: Recommendation[];
}

export interface AiProvider {
  readonly name: string;
  scoreLead(input: LeadScoringInput): LeadScoringResult;
  summarizeInteractions(input: SummarizationInput): SummarizationResult;
  recommendNextAction(input: RecommendationInput): RecommendationResult;
}
