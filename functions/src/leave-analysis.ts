export const sentiments = ['urgent_medical', 'urgent_family', 'academic', 'neutral', 'weak_reason'] as const;
export const recommendations = ['recommend_approval', 'needs_verification', 'manual_review'] as const;

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_VERTEX_EXPRESS_MODEL = 'gemini-3-flash-preview';

export function resolveGeminiClientConfig(apiKey: string, envModel?: string) {
  const trimmedKey = apiKey.trim();
  const isVertexExpress = trimmedKey.startsWith('AQ.');
  const model =
    envModel?.trim() || (isVertexExpress ? DEFAULT_VERTEX_EXPRESS_MODEL : DEFAULT_GEMINI_MODEL);
  return {
    isVertexExpress,
    model,
    clientOptions: isVertexExpress ? { vertexai: true, apiKey: trimmedKey } : { apiKey: trimmedKey },
  };
}

export const fallbackAnalysis = {
  status: 'fallback_manual_review',
  sentiment: null,
  confidenceScore: null,
  summary: 'Analisis AI belum tersedia. Tinjau alasan izin secara manual.',
  recommendation: 'manual_review',
} as const;

export const analysisSchema = {
  type: 'object',
  properties: {
    sentiment: { type: 'string', enum: [...sentiments] },
    confidenceScore: { type: 'number', minimum: 0, maximum: 1 },
    summary: { type: 'string' },
    recommendation: { type: 'string', enum: [...recommendations] },
  },
  required: ['sentiment', 'confidenceScore', 'summary', 'recommendation'],
  additionalProperties: false,
};

export function parseCompletedAnalysis(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const { sentiment, confidenceScore, summary, recommendation } = value as Record<string, unknown>;
  const category = sentiments.find((option) => option === sentiment);
  const hint = recommendations.find((option) => option === recommendation);
  if (!category || !hint || typeof summary !== 'string' || !summary.trim()
    || typeof confidenceScore !== 'number' || !Number.isFinite(confidenceScore)
    || confidenceScore < 0 || confidenceScore > 1) return null;
  return {
    status: 'completed' as const,
    sentiment: category,
    confidenceScore,
    summary: summary.trim().slice(0, 280),
    recommendation: hint,
  };
}

export function readCompletedAnalysis(value: unknown) {
  return value && typeof value === 'object' && 'status' in value && value.status === 'completed'
    ? parseCompletedAnalysis(value) : null;
}
