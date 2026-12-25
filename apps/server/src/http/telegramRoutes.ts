/**
 * D61 — Telegram posts each message for the bot here. The secret header proves it is Telegram;
 * the answer goes back in the response (see TelegramBot).
 */
import type { FastifyInstance } from 'fastify';
import { sameSecret, type TelegramBot, TelegramUpdateSchema, WEBHOOK_PATH } from '../telegram/TelegramBot';

export function registerTelegramRoutes(app: FastifyInstance, bot: TelegramBot): void {
  app.post(WEBHOOK_PATH, { bodyLimit: 256 * 1024 }, async (req, reply) => {
    if (!sameSecret(req.headers['x-telegram-bot-api-secret-token'] as string | undefined, bot.secret)) {
      return reply.code(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Not Telegram' } });
    }
    const update = TelegramUpdateSchema.safeParse(req.body);
    // an update the bot does not read is still taken, or Telegram would send it again and again
    const answer = update.success ? bot.reply(update.data) : null;
    return answer ? reply.send(answer) : reply.code(200).send({});
  });
}
