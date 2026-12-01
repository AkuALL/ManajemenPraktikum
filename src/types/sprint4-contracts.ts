/**
 * Kontrak Data Sprint 4 — Sistem Manajemen Praktikum
 * Referensi: docs/Jobdesc_Programmer_Manajemen_Praktikum_Sprint_4.md §3
 */

export type Sprint4UserRole = 'student' | 'asprak' | 'aslab';

export type LabConfig = {
  id: string;
  name: string;
  courseId: string;
  courseName: string;
  building: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  defaultGracePeriodMinutes: number;
  defaultFineAmount: number;
  isActive: boolean;
  managedBy: string;
};

export type BulkInsertType = 'lab' | 'student' | 'asprak';

export type BulkReviewStatus = 'pending' | 'accepted' | 'denied';

export interface BulkRowItem<T = Record<string, string | number>> {
  rowId: string;
  rawIndex: number;
  data: T;
  missingFields: string[];
  validationError: string | null;
  reviewStatus: BulkReviewStatus;
}

export type SessionRecord = {
  sessionId: string;
  classId: string;
  labId: string;
  title: string;
  locationName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  gracePeriodMinutes: number;
  fineAmount: number;
  startsAt: string;
  endsAt: string;
  openedAt?: string | null;
  closedAt?: string | null;
  status: 'scheduled' | 'open' | 'closed';
  openedBy?: string | null;
};

export type AttendanceStatus = 'on_time' | 'late' | 'excused' | 'absent';

export type AttendanceRecordV4 = {
  sessionId: string;
  classId: string;
  studentId: string;
  studentName: string;
  studentIdentifier: string;
  attendedAt: string;
  attendanceStatus: AttendanceStatus;
  minutesLate: number;
  fineId?: string | null;
};

export type FineStatus = 'unpaid' | 'pending' | 'paid' | 'waived' | 'failed';

export type FineRecord = {
  id: string; // fine_{sessionId}_{studentId}
  sessionId: string;
  sessionTitle: string;
  studentId: string;
  studentName: string;
  studentIdentifier: string;
  attendanceId: string;
  amount: number;
  minutesLate: number;
  status: FineStatus;
  issuedAt: string;
  paidAt?: string | null;
  transactionId?: string | null;
  isWaived: boolean;
  waiveReason?: string | null;
};

export type PaymentTransactionStatus = 'pending' | 'success' | 'failed';

export type PaymentTransaction = {
  orderId: string;
  fineId: string;
  studentId: string;
  sessionTitle: string;
  grossAmount: number;
  paymentType?: string | null;
  transactionStatus: PaymentTransactionStatus;
  snapToken: string;
  redirectUrl: string;
  createdAt: string;
  updatedAt: string;
};

export type AIAnalysisStatus = 'completed' | 'fallback_manual_review';

export type AIAnalysisResult = {
  status: AIAnalysisStatus;
  sentiment: 'urgent_medical' | 'urgent_family' | 'academic' | 'neutral' | 'weak_reason' | null;
  confidenceScore: number | null;
  summary: string;
  recommendation: 'recommend_approval' | 'needs_verification' | 'manual_review';
};

export type LeaveRequestV4 = {
  id: string;
  sessionId: string;
  classId: string;
  studentId: string;
  studentName: string;
  reason: string;
  documentUrl?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  aiAnalysis: AIAnalysisResult;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  createdAt: string;
};

export type Sprint4NotificationType =
  | 'FINE_ISSUED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_SUCCESS'
  | 'PAYMENT_FAILED';
