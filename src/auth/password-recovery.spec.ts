import { createHash } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { PasswordRecovery } from './password-recovery';
import { PrismaService } from '../prisma/prisma.service';

describe('password recovery', () => {
  const code = '0'.repeat(32);
  const password = 'Trail!2026';
  const digest = createHash('sha256').update(code).digest('hex');
  const record = { userId: 7n, tokenVersion: 4, expiresAt: new Date(Date.now() + 60000) };
  const lookup = jest.fn();
  const consume = jest.fn();
  const update = jest.fn();
  const tx = { passwordReset: { deleteMany: consume }, user: { updateMany: update } };
  const service = new PasswordRecovery({
    passwordReset: { findUnique: lookup },
    $transaction: (fn: (db: typeof tx) => Promise<void>) => fn(tx),
  } as unknown as PrismaService);
  beforeEach(() => jest.resetAllMocks());

  it('consumes the code and revokes prior sessions with the password update', async () => {
    lookup.mockResolvedValue(record);
    consume.mockResolvedValue({ count: 1 });
    update.mockResolvedValue({ count: 1 });
    await service.reset({ code, password });
    expect(lookup).toHaveBeenCalledWith({ where: { digest } });
    const args = update.mock.calls[0][0];
    expect(args.where).toEqual({ id: 7n, status: 'active', tokenVersion: 4 });
    expect(args.data.tokenVersion).toEqual({ increment: 1 });
    expect(await bcrypt.compare(password, args.data.passwordHash)).toBe(true);
  });

  it('rejects an expired code or one another request just consumed', async () => {
    lookup.mockResolvedValueOnce({ ...record, expiresAt: new Date(0) }).mockResolvedValueOnce(record);
    consume.mockResolvedValue({ count: 0 });
    await expect(service.reset({ code, password })).rejects.toThrow('Invalid or expired');
    await expect(service.reset({ code, password })).rejects.toThrow('Invalid or expired');
    expect(update).not.toHaveBeenCalled();
  });
});
