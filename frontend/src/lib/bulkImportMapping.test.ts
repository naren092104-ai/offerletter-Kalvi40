import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapCandidateImportHeaders } from './bulkImportMapping.ts';

test('joining date auto-map does not confuse Candidate Name with Date', () => {
  const headers = ['Candidate Name', 'School Name', 'Location', 'District', 'Mobile Number', 'Email', 'Joining Date'];
  const mapped = mapCandidateImportHeaders(headers);

  assert.equal(mapped.candidate_name, 'Candidate Name');
  assert.equal(mapped.joining_date, 'Joining Date');
});

test('joining date auto-map accepts common header variants', () => {
  const mapped = mapCandidateImportHeaders(['Full Name', 'Date of Joining', 'School', 'Email Address']);

  assert.equal(mapped.candidate_name, 'Full Name');
  assert.equal(mapped.joining_date, 'Date of Joining');
});
