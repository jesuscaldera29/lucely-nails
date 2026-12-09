import test from 'node:test';
import assert from 'node:assert/strict';
import { minutesToTime, overlaps, timeToMinutes } from '../src/availability.js';
import { signJwt, verifyJwt } from '../src/auth.js';

test('time conversion helpers work accurately', () => {
  assert.equal(timeToMinutes('09:30'), 570);
  assert.equal(minutesToTime(570), '09:30');
  assert.equal(minutesToTime(14 * 60 + 5), '14:05');
});

test('overlaps detects conflicting intervals without false positives on adjacent slots', () => {
  assert.equal(overlaps(540, 600, 570, 630), true);
  assert.equal(overlaps(540, 600, 600, 660), false);
  assert.equal(overlaps(600, 660, 540, 600), false);
});

test('JWT sign and verify round-trip succeeds and rejects tampered tokens', async () => {
  const secret = 'test-secret-key-lucely-nails';
  const token = await signJwt({ role: 'admin', user: 'lucely' }, secret, 60);
  const decoded = await verifyJwt(token, secret);
  assert.equal(decoded.role, 'admin');
  assert.equal(decoded.user, 'lucely');

  const tampered = token.slice(0, -2) + 'xx';
  assert.equal(await verifyJwt(tampered, secret), null);
  assert.equal(await verifyJwt(token, 'wrong-secret'), null);
});
