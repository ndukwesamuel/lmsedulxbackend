import { AdmissionStatus } from '../models/Admission';

// Explicit allow-list per PRD 4.3 — not a general state machine library.
export const ADMISSION_TRANSITIONS: Record<AdmissionStatus, AdmissionStatus[]> = {
  Applied: ['Reviewed', 'Withdrawn'],
  Reviewed: ['Interview', 'Rejected', 'Withdrawn'],
  Interview: ['Approved', 'Not Admitted', 'Withdrawn'],
  Approved: ['Registered', 'Withdrawn'],
  Registered: ['Active', 'Withdrawn'],
  Active: [],
  Rejected: [],
  'Not Admitted': [],
  Withdrawn: [],
};

export function isTransitionAllowed(from: AdmissionStatus, to: AdmissionStatus): boolean {
  return ADMISSION_TRANSITIONS[from]?.includes(to) ?? false;
}
