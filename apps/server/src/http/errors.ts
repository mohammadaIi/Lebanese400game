import type { FastifyInstance } from 'fastify';

/** An HTTP failure with one of the protocol's error codes. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Every HTTP error answers `{ error: { code, message } }`, like the socket acknowledgements. */
export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 413) return reply.code(413).send({ error: { code: 'PHOTO_INVALID', message: 'Too large' } });
    if (status === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Slow down a little' } });
    if (status && status < 500) return reply.code(status).send({ error: { code: 'BAD_REQUEST', message: (err as Error).message } });
    req.log.error({ err }, 'request failed');
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });
}
