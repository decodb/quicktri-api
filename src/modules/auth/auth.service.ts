import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from 'src/core/prisma/prisma.service';
import { SignUpDto } from './dto/signup.dto';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { MailService } from 'src/core/mail/mail.service';
import { MailTemplate } from 'src/core/mail/mail.types';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SignInDto } from './dto/signin.dto';
import { JwtService } from '@nestjs/jwt';
import { JwtPayload } from './types/jwt.types.dto';
import { ResendVerificationDto } from './dto/resend-verification-email.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly dummyHash: string;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private mail: MailService,
    private jwtService: JwtService,
  ) {
    this.dummyHash = bcrypt.hashSync(
      'dummy-password-for-timing',
      Number(this.config.getOrThrow<string>('PASSWORD_SALT_ROUNDS')),
    );
  }

  async signUp(dto: SignUpDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException(
        'Email already in use. Please try another email. ',
      );
    }

    const passwordHash = await bcrypt.hash(
      dto.password,
      parseInt(this.config.getOrThrow('PASSWORD_SALT_ROUNDS'), 10),
    );

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { newlyCreatedUser, newlyCreatedEmailVerificationToken, token } =
      await this.prisma.$transaction(async (tx) => {
        const newlyCreatedUser = await tx.user.create({
          data: {
            firstName: dto.firstName,
            lastName: dto.lastName,
            email: dto.email,
            passwordHash,
          },
        });

        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto
          .createHash('sha256')
          .update(token)
          .digest('hex');

        const newlyCreatedEmailVerificationToken =
          await tx.emailVerificationToken.upsert({
            where: { userId: newlyCreatedUser.id },
            create: {
              userId: newlyCreatedUser.id,
              token: tokenHash,
              expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
            },
            update: {
              token: tokenHash,
              isUsed: false,
              usedAt: null,
              expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
            },
          });

        return { newlyCreatedUser, newlyCreatedEmailVerificationToken, token };
      });

    const frontendUrl = this.config.getOrThrow<string>('FRONTEND_URL');
    const verifyLink = `${frontendUrl}/verify-email?token=${token}`;

    await this.mail.sendMail({
      to: newlyCreatedUser.email,
      template: MailTemplate.EMAIL_VERIFICATION,
      context: {
        firstName: newlyCreatedUser.firstName,
        verificationLink: verifyLink,
      },
    });

    return { email: newlyCreatedUser.email };
  }

  async verifyEmail(token: string) {
    const hashToken = crypto.createHash('sha256').update(token).digest('hex');

    const emailVerificationToken =
      await this.prisma.emailVerificationToken.findUnique({
        where: { token: hashToken },
        include: { user: true },
      });

    const now = new Date();

    if (
      !emailVerificationToken ||
      emailVerificationToken.isUsed ||
      now > new Date(emailVerificationToken.expiresAt)
    ) {
      throw new BadRequestException('Missing or invalid token. ');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: emailVerificationToken.userId },
        data: { isVerified: true },
      }),
      this.prisma.emailVerificationToken.delete({
        where: { token: hashToken },
      }),
    ]);

    await this.mail.sendMail({
      to: emailVerificationToken.user.email,
      template: MailTemplate.RESET_PASSWORD_SUCCESS,
      context: {
        firstName: emailVerificationToken.user.firstName,
        loginLink: `${this.config.get<string>('FRONTEND_URL')}/sign-in`,
      },
    });

    return { message: 'Email verified. You may continue to login.' };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

      const frontendUrl = this.config.getOrThrow<string>('FRONTEND_URL');
      const resetLink = `${frontendUrl}/reset-password?token=${token}`;

      await this.prisma.forgotPasswordToken.create({
        data: {
          token: tokenHash,
          usedAt: null,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
          userId: user.id,
        },
      });

      await this.mail.sendMail({
        to: dto.email,
        template: MailTemplate.FORGOT_PASSWORD,
        context: {
          firstName: user.firstName,
          resetLink,
        },
      });
    }

    return {
      message:
        'If an account with that email exists, a reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const incomingHashToken = crypto
      .createHash('sha256')
      .update(dto.token)
      .digest('hex');

    const forgotPasswordToken =
      await this.prisma.forgotPasswordToken.findUnique({
        where: { token: incomingHashToken },
        select: {
          id: true,
          isUsed: true,
          expiresAt: true,
          userId: true,
          user: {
            select: {
              firstName: true,
              email: true,
            },
          },
        },
      });

    if (
      !forgotPasswordToken ||
      forgotPasswordToken.isUsed ||
      new Date() > new Date(forgotPasswordToken.expiresAt)
    ) {
      throw new BadRequestException('Invalid or expired token.');
    }

    const passwordHash = await bcrypt.hash(
      dto.password,
      Number(this.config.getOrThrow<string>('PASSWORD_SALT_ROUNDS')),
    );

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: forgotPasswordToken.userId },
        data: {
          passwordHash,
        },
      }),
      this.prisma.forgotPasswordToken.update({
        where: { id: forgotPasswordToken.id },
        data: {
          isUsed: true,
          usedAt: new Date(),
        },
      }),
    ]);

    const frontendUrl = this.config.getOrThrow<string>('FRONTEND_URL');
    const loginLink = `${frontendUrl}/sign-in`;

    try {
      await this.mail.sendMail({
        to: forgotPasswordToken.user.email,
        template: MailTemplate.RESET_PASSWORD_SUCCESS,
        context: {
          firstName: forgotPasswordToken.user.firstName,
          resetDate: new Date().toDateString(),
          resetTime: new Date().toLocaleTimeString(),
          loginLink,
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send password reset confirmation email to ${forgotPasswordToken.user.email}`,
        error,
      );
    }

    return { message: 'Password successfully changed.' };
  }

  async signIn(dto: SignInDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({ where: { email } });

    const passwordsMatch = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? this.dummyHash,
    );

    if (!user || !passwordsMatch) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    // checked AFTER the password, so only the account's real owner can learn it's unverified
    if (!user.isVerified) {
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email to log in.',
      });
    }

    const { id, firstName, lastName, role } = user;

    const { accessToken, refreshToken } = this.generateTokens({
      sub: id,
      email: user.email,
      role,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const tokenHash = this.hashToken(refreshToken);

    await this.prisma.$transaction([
      this.prisma.refreshToken.upsert({
        where: { userId: id },
        update: { tokenHash, revoked: false, expiresAt },
        create: { userId: id, tokenHash, expiresAt },
      }),
      this.prisma.user.update({
        where: { id },
        data: { lastActiveAt: new Date() },
      }),
    ]);

    return {
      user: { id, firstName, lastName, email: user.email, role },
      accessToken,
      refreshToken,
    };
  }

  async resendVerificationByEmail(dto: ResendVerificationDto) {
    const genericResponse = {
      message:
        'If an account exists and still needs verifying, a new verification email is on its way.',
    };

    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.isVerified) return genericResponse;

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.prisma.emailVerificationToken.upsert({
      where: { userId: user.id },
      create: { userId: user.id, token: tokenHash, expiresAt },
      update: { token: tokenHash, isUsed: false, usedAt: null, expiresAt },
    });

    const frontendUrl = this.config.getOrThrow<string>('FRONTEND_URL');
    const verificationLink = `${frontendUrl}/verify-email?token=${token}`;

    this.mail
      .sendMail({
        to: user.email,
        template: MailTemplate.EMAIL_VERIFICATION,
        context: { firstName: user.firstName, verificationLink },
      })
      .catch((error: unknown) =>
        this.logger.error(
          `Failed to send verification email to user ${user.id}`,
          error instanceof Error ? error.stack : String(error),
        ),
      );

    return genericResponse;
  }

  async getMe(userId: string) {
    if (!userId) {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        isVerified: true,
      },
    });

    // token is valid but the account was deleted or never verified: treat as logged out
    if (!user || !user.isVerified) {
      throw new UnauthorizedException();
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { isVerified, ...profile } = user;
    return profile;
  }

  private generateTokens(payload: JwtPayload) {
    return {
      accessToken: this.generateAccessToken(payload),
      refreshToken: this.generateRefreshToken(payload),
    };
  }

  private generateAccessToken(payload: JwtPayload): string {
    return this.jwtService.sign(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: this.config.getOrThrow<number>('JWT_ACCESS_TTL'),
    });
  }

  private generateRefreshToken(payload: JwtPayload): string {
    return this.jwtService.sign(
      { sub: payload.sub },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.config.getOrThrow<number>('JWT_REFRESH_TTL'),
      },
    );
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
