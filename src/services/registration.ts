import { Types } from 'mongoose';
import { nextSequence } from '../models/Counter';
import { IRegistrationDetails } from '../models/Admission';

const MAX_DOC_BYTES = 1_500_000; // ~1.5 MB per document, base64-inlined in Mongo

// Rough byte size of a base64 data URI's payload.
function base64Bytes(dataUri: string): number {
  const comma = dataUri.indexOf(',');
  const b64 = comma >= 0 ? dataUri.slice(comma + 1) : dataUri;
  return Math.floor((b64.length * 3) / 4);
}

export function validateDocument(
  dataUri: unknown,
  label: string,
  allowedPrefixes: string[]
): string | null {
  if (typeof dataUri !== 'string' || !dataUri.startsWith('data:')) {
    return `${label} must be a base64 data URI`;
  }
  if (!allowedPrefixes.some((p) => dataUri.startsWith(p))) {
    return `${label} must be one of: ${allowedPrefixes.join(', ')}`;
  }
  if (base64Bytes(dataUri) > MAX_DOC_BYTES) {
    return `${label} exceeds the 1.5 MB limit`;
  }
  return null;
}

// Fields that must be present before an admission can move to Registered.
export function missingRegistrationFields(reg: IRegistrationDetails | undefined): string[] {
  if (!reg) return ['registration form'];
  const missing: string[] = [];
  if (!reg.dob) missing.push('date of birth');
  if (!reg.gender) missing.push('gender');
  if (!reg.residentialAddress) missing.push('residential address');
  const hasAnyGuardian = [reg.father, reg.mother, reg.guardian].some((g) => g?.name && g?.phone);
  if (!hasAnyGuardian) missing.push('at least one parent/guardian with name and phone');
  if (!reg.passportPhoto) missing.push('passport photograph');
  if (!reg.birthCertificate) missing.push('birth certificate');
  return missing;
}

export async function generateRegistrationNumber(
  schoolCode: string,
  schoolId: Types.ObjectId | string
): Promise<string> {
  const year = new Date().getFullYear();
  const seq = await nextSequence(`reg:${schoolId.toString()}:${year}`);
  return `${schoolCode}/${year}/${String(seq).padStart(4, '0')}`;
}
