import type { FastifyRequest } from 'fastify';
import type { AuthUser, TokenService } from '../auth/tokens';
import { HttpError } from './errors';

/** Who is calling: always from the game session token (`Authorization: Bearer …`), never from the body. */
export async function callerOf(tokens: TokenService, req: FastifyRequest): Promise<AuthUser> {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in first');
  try {
    return await tokens.verify(h.slice(7));
  } catch {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Session expired — sign in again');
  }
}
