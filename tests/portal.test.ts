import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createReviewLinkRecord,
  sanitizeBriefForClientPortal,
  stripTokenHashesForDeveloper,
} from '../server/portal.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  sanitizePlainText,
  verifyPassword,
  verifyTokenHash,
} from '../server/security.js';
import { createBakerySampleBrief } from '../server/store.js';

test('Review link tokens are random, stored hashed with SHA-256, and verified in constant time', () => {
  const { record, rawToken } = createReviewLinkRecord({
    label: 'Bakery Client Review',
    clientName: 'Priya',
    clientEmail: 'priya@example.com',
    expiresInDays: 7,
  });

  assert.ok(rawToken.length >= 40);
  assert.notEqual(record.tokenHash, rawToken, 'Raw token must never be stored in record');
  assert.equal(record.tokenHash, hashToken(rawToken));
  assert.equal(verifyTokenHash(rawToken, record.tokenHash), true);
  assert.equal(verifyTokenHash(generateSecureToken(32), record.tokenHash), false);
  assert.equal(record.tokenPreview, rawToken.slice(-6));
  assert.equal(record.revokedAt, null);
  assert.ok(new Date(record.expiresAt).getTime() > Date.now());
});

test('Password hashing uses scrypt with unique salts and rejects wrong passwords', () => {
  const hashA = hashPassword('StrongPass!2026');
  const hashB = hashPassword('StrongPass!2026');

  assert.notEqual(hashA, hashB, 'Same password must produce distinct salted hashes');
  assert.equal(verifyPassword('StrongPass!2026', hashA), true);
  assert.equal(verifyPassword('WrongPassword', hashA), false);
  assert.equal(verifyPassword('', hashA), false);
});

test('Client portal sanitization strips internal token hashes, ownerId, and ruleTrace', () => {
  const brief = createBakerySampleBrief();
  const { record } = createReviewLinkRecord({ label: 'External Review', expiresInDays: 7 });
  brief.ownerId = 'usr_secret1';
  brief.reviewLinks = [record];

  const devSafe = stripTokenHashesForDeveloper(brief);
  assert.equal(devSafe.reviewLinks?.[0]?.tokenHash, '');

  const clientSafe = sanitizeBriefForClientPortal(brief, record) as Record<string, unknown>;
  assert.equal('ownerId' in clientSafe, false);
  assert.equal('ruleTrace' in clientSafe, false);
  assert.equal('reviewLinks' in clientSafe, false);
  assert.ok(Array.isArray(clientSafe.items));
  assert.ok(Array.isArray(clientSafe.verifiedApprovals));
});

test('sanitizePlainText trims and enforces max length cleanly', () => {
  assert.equal(sanitizePlainText('   hello\u0000world  ', 50), 'helloworld');
  assert.equal(sanitizePlainText('a'.repeat(120), 20).length, 20);
  assert.equal(sanitizePlainText(12345, 20), '');
});
