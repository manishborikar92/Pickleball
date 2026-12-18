import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { buildConfig } from '../../src/config/env.js';
import { getPrisma } from '../../src/lib/prisma.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';

test('PostgreSQL serializes competing OTP sends and verification, including after a resend', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.pathname, /[_-](test|lifecycle)$/);
  const prisma = getPrisma();
  const phone = `+919${randomInt(100000000, 999999999)}`;
  t.after(async () => {
    await prisma.otpRequest.deleteMany({ where: { phone } });
    await prisma.user.deleteMany({ where: { phone } });
  });
  let now = new Date();
  const config = buildConfig({ otp: { mode: 'test', testCode: '123456' } });
  const deliveries = [];
  const service = createAuthService({
    config, repository: createAuthRepository({ prisma }), clock: () => now,
    otpProvider: { sendOtp: async (payload) => deliveries.push(payload) },
  });

  const sends = await Promise.allSettled([service.sendCustomerOtp({ phone }), service.sendCustomerOtp({ phone })]);
  assert.equal(sends.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(sends.find(({ status }) => status === 'rejected').reason.details.code, 'OTP_COOLDOWN');
  assert.equal(deliveries.length, 1);
  now = new Date(now.getTime() + 30000);
  config.otp.testCode = '654321';
  await service.sendCustomerOtp({ phone });
  const verify = (otp) => service.verifyCustomerOtp({ phone, otp });
  await assert.rejects(verify('123456'), /Invalid OTP/);
  const verifies = await Promise.allSettled([verify('654321'), verify('654321')]);
  assert.equal(verifies.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(verifies.find(({ status }) => status === 'fulfilled').value.next_step, 'complete_onboarding');
  await assert.rejects(verify('123456'), /OTP expired or not found/);
  assert.equal(await prisma.authSession.count({ where: { user: { phone } } }), 1);
  assert.equal(await prisma.otpRequest.count({ where: { phone } }), 2);
});
