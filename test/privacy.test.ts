import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inCidr, validCidr } from '../worker/network.ts'
import { maskPhone, normalPhone, redact } from '../worker/privacy.ts'

test('the same phone number typed in different ways is one student', () => {
  for (const p of ['9876543210', '09876543210', '+91 98765 43210', '91-98765-43210']) assert.equal(normalPhone(p), '+919876543210')
  for (const p of ['12345', '1876543210', 'hello', '']) assert.equal(normalPhone(p), null)
})
test('masks show only the last two digits', () => assert.equal(maskPhone('+919876543210'), '+91 •••••• 10'))
test('contacts typed inside messages are hidden, ordinary numbers are not', () => {
  assert.equal(redact('call 98765 43210 or a.b@x.com'), 'call [number hidden] or [email hidden]')
  assert.equal(redact('+91-98765-43210'), '[number hidden]')
  for (const ok of ['Fees are 2,50,000', 'Visit on 2027-01-15', 'Room 204 at 10:30']) assert.equal(redact(ok), ok)
})
test('network ranges', () => {
  assert.ok(inCidr('203.0.113.7', '203.0.113.0/28'))
  assert.ok(!inCidr('203.0.113.17', '203.0.113.0/28'))
  assert.ok(inCidr('2001:db8::5', '2001:db8::/32'))
  assert.ok(!inCidr('10.0.0.1', '::/32'))
  for (const bad of ['0.0.0.0/0', 'nonsense', '1.2.3.4/99', '1.2.3.999']) assert.ok(!validCidr(bad), bad)
  assert.ok(validCidr('203.0.113.7'))
})
