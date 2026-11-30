import type { AIAnalysisResult } from '@/types';

export const MANUAL_LEAVE_ANALYSIS: AIAnalysisResult = {
  status: 'fallback_manual_review',
  sentiment: null,
  confidenceScore: null,
  summary: 'Analisis AI belum tersedia. Tinjau alasan izin secara manual.',
  recommendation: 'manual_review',
};

export const AI_SENTIMENT_LABELS = {
  urgent_medical: 'Urgensi medis',
  urgent_family: 'Urgensi keluarga',
  academic: 'Akademik',
  neutral: 'Netral',
  weak_reason: 'Alasan perlu diperjelas',
} satisfies Record<NonNullable<AIAnalysisResult['sentiment']>, string>;

export const AI_RECOMMENDATION_LABELS = {
  recommend_approval: 'Pertimbangkan persetujuan',
  needs_verification: 'Perlu verifikasi',
  manual_review: 'Tinjauan manual',
} satisfies Record<AIAnalysisResult['recommendation'], string>;

export function parseLeaveAnalysis(value: unknown): AIAnalysisResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Partial<AIAnalysisResult>;
  if (data.status === 'fallback_manual_review') return MANUAL_LEAVE_ANALYSIS;
  if (data.status !== 'completed' || !data.sentiment ||
      !Object.hasOwn(AI_SENTIMENT_LABELS, data.sentiment) ||
      !data.recommendation || !Object.hasOwn(AI_RECOMMENDATION_LABELS, data.recommendation) ||
      typeof data.confidenceScore !== 'number' || !Number.isFinite(data.confidenceScore) ||
      data.confidenceScore < 0 || data.confidenceScore > 1 ||
      typeof data.summary !== 'string' || !data.summary.trim()) return undefined;

  return {
    status: 'completed',
    sentiment: data.sentiment,
    confidenceScore: data.confidenceScore,
    summary: data.summary.trim().slice(0, 280),
    recommendation: data.recommendation,
  };
}
