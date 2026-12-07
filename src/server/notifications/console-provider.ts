import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { last4 } from '@/lib/phone';
import { env } from '../env';
import { log } from '../log';
import type { MessagingProvider, TemplateMessage } from './provider';

/*
 * Development and staging without Meta (NOTIFICATIONS_PROVIDER=console): nothing is sent. Each
 * message logs a masked preview (template, last four digits, how many values, whether a PDF
 * came with it). In development the full message is also written to `.data/outbox/` (git-ignored),
 * like the email outbox (D-341), so wording and amounts can be checked locally.
 */
export function consoleProvider(): MessagingProvider {
  return {
    name: 'console',
    async sendTemplate(msg: TemplateMessage) {
      const id = `console-${randomUUID()}`;
      log('info', 'whatsapp.preview', { template: msg.template, language: msg.language, toLast4: last4(msg.to), values: msg.bodyParams.length, document: Boolean(msg.document) });
      if (env().NODE_ENV === 'development') {
        const dir = join(process.cwd(), '.data', 'outbox');
        await mkdir(dir, { recursive: true });
        const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-whatsapp-${msg.template}.json`;
        await writeFile(join(dir, name), JSON.stringify({ id, toLast4: last4(msg.to), template: msg.template, language: msg.language, values: msg.bodyParams, document: msg.document }, null, 2));
      }
      return { ok: true as const, id };
    },
    async uploadMedia(bytes: Buffer, _mime: string, filename: string) {
      if (env().NODE_ENV === 'development') {
        const dir = join(process.cwd(), '.data', 'outbox');
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${filename}`), bytes);
      }
      return { ok: true as const, id: `console-media-${randomUUID()}` };
    },
  };
}
