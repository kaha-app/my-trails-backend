import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { createTransport } from 'nodemailer';
import * as bcrypt from 'bcrypt';
import { SignupDto } from './dto/signup.dto';
import { PrismaService } from '../prisma/prisma.service';

export class ForgotPasswordDto extends PickType(SignupDto, [
  'email',
] as const) {}
export class ResetPasswordDto extends PickType(SignupDto, [
  'password',
] as const) {
  @ApiProperty({
    description: 'One-time hexadecimal password reset code from the email',
    example: '0123456789abcdef0123456789abcdef',
  })
  @IsString()
  @Matches(/^[0-9a-f]{32}$/)
  code: string;
}

const digest = (code: string) =>
  createHash('sha256').update(code).digest('hex');
const invalid = () => new BadRequestException('Invalid or expired reset code');

@Injectable()
export class PasswordRecovery {
  constructor(private readonly db: PrismaService) {}

  request(email: string) {
    const appPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
    const from = process.env.RESET_EMAIL_FROM;
    if (!appPassword || !from)
      throw new ServiceUnavailableException('Email recovery unavailable');
    void this.deliver(email, appPassword, from).catch(() =>
      Logger.error(
        'Password recovery email delivery failed',
        'PasswordRecovery',
      ),
    );
    return { message: 'If the account exists, a reset code will be emailed.' };
  }

  private async deliver(email: string, appPassword: string, from: string) {
    const user = await this.db.user.findUnique({
      where: { email },
      select: { id: true, status: true, tokenVersion: true },
    });
    if (!user || user.status !== 'active') return;
    const code = randomBytes(16).toString('hex');
    const data = {
      digest: digest(code),
      expiresAt: new Date(Date.now() + 15 * 60000),
      tokenVersion: user.tokenVersion,
    };
    await this.db.passwordReset.upsert({
      where: { userId: user.id },
      update: data,
      create: { userId: user.id, ...data },
    });
    const mailer = createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: from, pass: appPassword },
      connectionTimeout: 10000,
      socketTimeout: 30000,
    });
    await mailer.sendMail({
      from: { name: 'Kaha Trails', address: from },
      to: { name: '', address: email },
      subject: 'Reset your Kaha Trails password',
      text: `Paste this code into Kaha Trails within 15 minutes to choose a new password.\n\n${code}\n\nIf you did not request this, you can ignore this email.`,
    });
    Logger.log('Reset email accepted by Gmail SMTP', 'PasswordRecovery');
  }

  async reset({ code, password }: ResetPasswordDto) {
    const hash = digest(code);
    const record = await this.db.passwordReset.findUnique({
      where: { digest: hash },
    });
    if (!record || record.expiresAt <= new Date()) throw invalid();
    const passwordHash = await bcrypt.hash(password, 10);
    await this.db.$transaction(async (tx) => {
      const used = await tx.passwordReset.deleteMany({
        where: { digest: hash, expiresAt: { gt: new Date() } },
      });
      if (!used.count) throw invalid();
      const updated = await tx.user.updateMany({
        where: {
          id: record.userId,
          status: 'active',
          tokenVersion: record.tokenVersion,
        },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      if (!updated.count) throw invalid();
    });
    return { message: 'Password updated' };
  }
}
