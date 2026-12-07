import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import * as fs from 'fs';
import * as path from 'path';
import { MailOptions, MailTemplate } from './mail.types';

export interface QuizEmailQuiz {
  id: string;
  title: string;
  startTime: Date;
  endTime: Date;
}

@Injectable()
export class MailService {
  private transporter: nodemailer.Transporter;

  private readonly subjectMap: Record<MailTemplate, string> = {
    [MailTemplate.EMAIL_VERIFICATION]: 'Verify your email address',
    [MailTemplate.FORGOT_PASSWORD]: 'Reset your password',
    [MailTemplate.RESET_PASSWORD_SUCCESS]: 'Password successfully reset',
  };

  constructor(private config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.config.getOrThrow<string>('MAIL_HOST'),
      port: parseInt(this.config.getOrThrow<string>('MAIL_PORT'), 10),
      secure: true,
      auth: {
        user: this.config.getOrThrow<string>('EMAIL_USER'),
        pass: this.config.getOrThrow<string>('EMAIL_PASS'),
      },
    });
  }

  // Existing email functionality
  async sendMail({ to, template, context }: MailOptions): Promise<void> {
    const html = this.renderTemplate(template, context);

    await this.transporter.sendMail({
      from: `"Quicktri" <${this.config.getOrThrow<string>('EMAIL_USER')}>`,
      to,
      subject: this.subjectMap[template],
      html,
    });
  }

  // Quiz announcement email
  async sendQuizAnnouncement(params: {
    to: string;
    firstName: string;
    quiz: QuizEmailQuiz;
  }): Promise<void> {
    const { to, firstName, quiz } = params;

    await this.sendQuizEmail({
      to,
      subject: `New quiz scheduled: ${quiz.title}`,
      heading: 'A new quiz is on the way',
      intro: `Hi ${firstName}, a new quiz has been scheduled on Quicktri. Save the date and get ready to race the clock.`,
      quiz,
      ctaLabel: 'View quiz',
    });
  }

  // Quiz reminder email
  async sendQuizReminder(params: {
    to: string;
    firstName: string;
    quiz: QuizEmailQuiz;
  }): Promise<void> {
    const { to, firstName, quiz } = params;

    await this.sendQuizEmail({
      to,
      subject: `Starting in 15 minutes: ${quiz.title}`,
      heading: 'Your quiz starts in 15 minutes',
      intro: `Hi ${firstName}, get ready: the quiz below kicks off shortly. Join early so you don't lose a second.`,
      quiz,
      ctaLabel: 'Join quiz',
    });
  }

  // Shared quiz email sender
  private async sendQuizEmail(params: {
    to: string;
    subject: string;
    heading: string;
    intro: string;
    quiz: QuizEmailQuiz;
    ctaLabel: string;
  }): Promise<void> {
    const { to, subject, heading, intro, quiz, ctaLabel } = params;

    await this.transporter.sendMail({
      from: `"Quicktri" <${this.config.getOrThrow<string>('EMAIL_USER')}>`,
      to,
      subject,
      html: this.renderQuizEmail({
        heading,
        intro,
        quiz,
        ctaLabel,
      }),
    });
  }

  // Format quiz dates using the configured timezone
  private formatDate(date: Date): string {
    return new Intl.DateTimeFormat('en-ZA', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone: this.config.get<string>('APP_TIMEZONE', 'Africa/Johannesburg'),
    }).format(date);
  }

  // Prevent HTML injection
  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };

      return entities[char];
    });
  }

  // Generate quiz email HTML
  private renderQuizEmail(opts: {
    heading: string;
    intro: string;
    quiz: QuizEmailQuiz;
    ctaLabel: string;
  }): string {
    const { heading, intro, quiz, ctaLabel } = opts;

    const frontendUrl = this.config
      .getOrThrow<string>('FRONTEND_URL')
      .replace(/\/+$/, '');

    const url = `${frontendUrl}/quizzes/${encodeURIComponent(quiz.id)}`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
<tr><td align="center">

<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:100%;background-color:#ffffff;border:2px solid #121117;border-radius:16px;overflow:hidden;">

<tr><td>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr>
<td width="34%" style="background-color:#3DDABE;height:6px;font-size:0;line-height:0;">&nbsp;</td>
<td width="33%" style="background-color:#FF7AAC;height:6px;font-size:0;line-height:0;">&nbsp;</td>
<td width="33%" style="background-color:#FFE03D;height:6px;font-size:0;line-height:0;">&nbsp;</td>
</tr>
</table>
</td></tr>

<tr><td style="padding:32px 40px 0 40px;" align="center">
<h1 style="margin:0;font-size:22px;line-height:1.3;color:#121117;">
${this.escapeHtml(heading)}
</h1>
</td></tr>

<tr><td style="padding:14px 40px 0 40px;" align="center">
<p style="margin:0;font-size:15px;line-height:1.6;color:#5a5a63;">
${this.escapeHtml(intro)}
</p>
</td></tr>

<tr><td style="padding:24px 40px 0 40px;" align="center">
<table role="presentation" cellpadding="0" cellspacing="0" style="background-color:#FFF6CC;border:1.5px solid #FFE03D;border-radius:8px;">
<tr>
<td style="padding:14px 18px;font-size:14px;line-height:1.6;color:#121117;" align="center">
<strong>${this.escapeHtml(quiz.title)}</strong><br>
Starts: ${this.escapeHtml(this.formatDate(quiz.startTime))}<br>
Ends: ${this.escapeHtml(this.formatDate(quiz.endTime))}
</td>
</tr>
</table>
</td></tr>

<tr><td style="padding:28px 40px 0 40px;" align="center">
<table role="presentation" cellpadding="0" cellspacing="0">
<tr>
<td style="background-color:#3DDABE;border:2px solid #121117;border-radius:10px;">
<a href="${this.escapeHtml(url)}" target="_blank" style="display:inline-block;padding:14px 36px;font-size:15px;font-weight:bold;color:#121117;text-decoration:none;">
${this.escapeHtml(ctaLabel)}
</a>
</td>
</tr>
</table>
</td></tr>

<tr><td style="padding:28px 40px 32px 40px;" align="center">
<p style="margin:0;font-size:12px;line-height:1.6;color:#b0b0b8;">
Quicktri &middot; Live quizzes, ranked in real time<br>
You're receiving this because you have a verified Quicktri account.
</p>
</td></tr>

</table>

</td></tr>
</table>
</body>
</html>`;
  }

  // Existing template rendering functionality
  private renderTemplate(
    template: MailTemplate,
    context: Record<string, string>,
  ): string {
    const filePath = path.join(
      process.cwd(),
      'src',
      'core',
      'mail',
      'templates',
      `${template}.html`,
    );

    let html = fs.readFileSync(filePath, 'utf-8');

    for (const [key, value] of Object.entries(context)) {
      html = html.replaceAll(`{{${key}}}`, this.escapeHtml(value));
    }

    return html;
  }
}
