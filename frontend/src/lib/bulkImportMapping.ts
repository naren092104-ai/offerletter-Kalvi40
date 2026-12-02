export type CandidateImportField = 'candidate_name' | 'school_name' | 'location' | 'district' | 'phone' | 'email' | 'joining_date';

const FIELD_ALIASES: Record<CandidateImportField, string[]> = {
  candidate_name: ['candidate name', 'name', 'candidate', 'full name'],
  school_name: ['school name', 'school', 'schools', 'school names', 'institution', 'school/college', 'center', 'centre'],
  location: ['location', 'village', 'town', 'city', 'place', 'address'],
  district: ['district', 'dist'],
  phone: ['phone', 'phone number', 'mobile', 'mobile number', 'contact', 'telephone'],
  email: ['email', 'email address', 'email id', 'mail'],
  joining_date: ['joining date', 'join date', 'date of joining', 'start date', 'date of commencement', 'doj', 'joiningdate'],
};

function normalizeHeader(header: string): string {
  return header
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function mapCandidateImportHeaders(headers: string[]): Record<CandidateImportField, string> {
  const normalizedHeaders = headers.map((header) => ({ header, normalized: normalizeHeader(header) }));
  const mapping = {} as Record<CandidateImportField, string>;

  for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<[CandidateImportField, string[]]>) {
    const normalizedAliases = aliases.map(normalizeHeader);
    const exactMatch = normalizedHeaders.find(({ normalized }) => normalizedAliases.includes(normalized));
    const partialMatch = exactMatch || normalizedHeaders.find(({ normalized }) =>
      normalizedAliases.some((alias) => alias.length >= 5 && normalized.includes(alias)),
    );
    mapping[field] = partialMatch?.header ?? '';
  }

  return mapping;
}
