import { ADMISSION_STATUSES, AdmissionStatus } from '../models/Admission';
import { ADMISSION_TRANSITIONS, isTransitionAllowed } from '../services/admissionTransitions';

describe('admission transition map', () => {
  const allStatuses = ADMISSION_STATUSES as readonly AdmissionStatus[];

  it('covers every status as a source in the transition map', () => {
    allStatuses.forEach((status) => {
      expect(ADMISSION_TRANSITIONS[status]).toBeDefined();
    });
  });

  const expectedAllowed: Array<[AdmissionStatus, AdmissionStatus]> = [
    ['Applied', 'Reviewed'],
    ['Applied', 'Withdrawn'],
    ['Reviewed', 'Interview'],
    ['Reviewed', 'Rejected'],
    ['Reviewed', 'Withdrawn'],
    ['Interview', 'Approved'],
    ['Interview', 'Not Admitted'],
    ['Interview', 'Withdrawn'],
    ['Approved', 'Registered'],
    ['Approved', 'Withdrawn'],
    ['Registered', 'Active'],
    ['Registered', 'Withdrawn'],
  ];

  it.each(expectedAllowed)('allows %s -> %s', (from, to) => {
    expect(isTransitionAllowed(from, to)).toBe(true);
  });

  it('rejects Applied -> Active directly', () => {
    expect(isTransitionAllowed('Applied', 'Active')).toBe(false);
  });

  it('rejects Withdrawn from Active (terminal, different process)', () => {
    expect(isTransitionAllowed('Active', 'Withdrawn')).toBe(false);
  });

  it('rejects Rejected reachable only from Reviewed', () => {
    expect(isTransitionAllowed('Applied', 'Rejected')).toBe(false);
    expect(isTransitionAllowed('Interview', 'Rejected')).toBe(false);
    expect(isTransitionAllowed('Reviewed', 'Rejected')).toBe(true);
  });

  it('rejects Not Admitted reachable only from Interview', () => {
    expect(isTransitionAllowed('Reviewed', 'Not Admitted')).toBe(false);
    expect(isTransitionAllowed('Approved', 'Not Admitted')).toBe(false);
    expect(isTransitionAllowed('Interview', 'Not Admitted')).toBe(true);
  });

  const terminalStatuses: AdmissionStatus[] = ['Active', 'Rejected', 'Not Admitted', 'Withdrawn'];

  it.each(terminalStatuses)('has no outgoing transitions from terminal status %s', (status) => {
    expect(ADMISSION_TRANSITIONS[status]).toEqual([]);
    allStatuses.forEach((to) => {
      expect(isTransitionAllowed(status, to)).toBe(false);
    });
  });

  it('rejects every non-adjacent skip (exhaustive matrix check)', () => {
    const allowedPairs = new Set(
      allStatuses.flatMap((from) => ADMISSION_TRANSITIONS[from].map((to) => `${from}->${to}`))
    );

    allStatuses.forEach((from) => {
      allStatuses.forEach((to) => {
        const shouldBeAllowed = allowedPairs.has(`${from}->${to}`);
        expect(isTransitionAllowed(from, to)).toBe(shouldBeAllowed);
      });
    });
  });
});
