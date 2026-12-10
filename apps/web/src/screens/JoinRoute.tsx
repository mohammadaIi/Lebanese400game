import { RoomCodeSchema } from '@l400/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { errorText } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast, useApp } from '../net/store';
import { takeReturn } from '../net/auth';
import { ChooseUsername } from './Account';
import { Welcome } from './Welcome';

/**
 * Invite links: /join/CODE (take a seat) and /watch/CODE (ask to spectate).
 * Signs the guest in first if needed, then continues to the room (spec §13.3).
 */
export function JoinRoute({ watch = false }: { watch?: boolean }) {
  const { t } = useTranslation();
  const { code = '' } = useParams();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const [offerWatch, setOfferWatch] = useState(false);
  const started = useRef(false);
  const parsed = RoomCodeSchema.safeParse(code);

  useEffect(() => {
    if (!session || session.needsUsername || started.current) return;
    if (!parsed.success) {
      toast(t('errors.ROOM_NOT_FOUND'), 'error');
      nav('/', { replace: true });
      return;
    }
    started.current = true;
    takeReturn(); // we are where the invite pointed
    client.connect();
    client.resetRoom();
    const c = parsed.data;
    const go = watch ? client.request('spectate:request', { code: c }) : client.request('room:join', { code: c });
    go.then(() => nav(`/room/${c}`, { replace: true })).catch((err: unknown) => {
      const codeErr = err instanceof RequestError ? err.error.code : undefined;
      if (!watch && (codeErr === 'MATCH_IN_PROGRESS' || codeErr === 'LEFT_MATCH' || codeErr === 'ROOM_FULL')) {
        setOfferWatch(true);
        return;
      }
      toast(errorText(t, codeErr), 'error');
      nav('/', { replace: true });
    });
  }, [session, parsed.success, parsed.data, watch, nav, t]);

  if (!session) return <Welcome />;
  if (session.needsUsername) return <ChooseUsername />;

  if (offerWatch) {
    return (
      <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{t('errors.MATCH_IN_PROGRESS')}</p>
        <div className="flex gap-2">
          <button className="btn btn-primary" onClick={() => nav(`/watch/${code}`, { replace: true })} data-testid="ask-watch">
            👁 {t('home.watch')}
          </button>
          <button className="btn btn-ghost" onClick={() => nav('/', { replace: true })}>
            {t('common.close')}
          </button>
        </div>
      </main>
    );
  }
  return <main className="flex min-h-full items-center justify-center opacity-80">{t('common.loading')}</main>;
}
