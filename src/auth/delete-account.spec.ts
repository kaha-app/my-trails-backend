import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

jest.mock('../config/jwt.config', () => ({
  jwtConfig: {
    secret: 'test-secret-with-at-least-32-characters',
    refreshSecret: 'test-refresh-secret-with-32-characters',
  },
}));

describe('AuthService.deleteAccount', () => {
  const hash = bcrypt.hashSync('CorrectPass1!', 4);
  const user = {
    id: BigInt(7),
    email: 'person@example.com',
    passwordHash: hash,
    status: 'active' as const,
    tokenVersion: 3,
  };
  const users = {
    findByIdWithPassword: jest.fn(),
    softDelete: jest.fn(),
  };
  const service = new AuthService(
    users as unknown as UsersService,
    {} as JwtService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    users.findByIdWithPassword.mockResolvedValue(user);
    users.softDelete.mockResolvedValue(true);
  });

  it('soft-deletes after matching the account email and password', async () => {
    await expect(
      service.deleteAccount(BigInt(7), 'PERSON@example.com', 'CorrectPass1!'),
    ).resolves.toEqual({ message: 'Account deleted successfully' });
    expect(users.softDelete).toHaveBeenCalledWith(BigInt(7), 3);
  });

  it.each([
    ['other@example.com', 'CorrectPass1!'],
    ['person@example.com', 'WrongPass1!'],
  ])('rejects incorrect credentials', async (email, password) => {
    await expect(
      service.deleteAccount(BigInt(7), email, password),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.softDelete).not.toHaveBeenCalled();
  });

  it('rejects a deletion when the account changed concurrently', async () => {
    users.softDelete.mockResolvedValue(false);
    await expect(
      service.deleteAccount(BigInt(7), user.email, 'CorrectPass1!'),
    ).rejects.toThrow('Account changed; please sign in again');
  });
});
