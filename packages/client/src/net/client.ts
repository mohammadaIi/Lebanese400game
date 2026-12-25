/**
 * Socket.IO client: typed requests with acknowledgements, automatic rejoin
 * after reconnecting (D14: the player gets their seat back), and fan-out of
 * server snapshots to the store and the game driver.
 */
import {
  type AccountSettings,
  type Ack,
  type ApiError,
  type AppNotification,
  type ClientAction,
  type GameSnapshot,
  getSticker,
  type GuestLoginResponse,
  type PresenceStatus,
  type RoomPreview,
  type RoomSnapshot,
  type StickerId,
} from '@l400/shared';
import { io, type Socket } from 'socket.io-client';
import { serverUrl } from '../config';
import { accountSettings } from './accountSettings';
import { socialEvents } from './social';
import { type Session, setSession, useApp } from './store';

export class RequestError extends Error {
  constructor(readonly error: ApiError) {
    super(error.message);
  }
}

type GameListener = (snap: GameSnapshot) => void;

class GameClient {
  private socket: Socket | null = null;
  private gameListeners = new Set<GameListener>();
  private hadConnection = false;
  private stickerKey = 0;
  /** D53 — is the game on screen (app in front, browser tab shown)? The server pushes only when no device is. */
  private onScreen = true;

  // ---- HTTP ----------------------------------------------------------------

  async guestLogin(displayName: string): Promise<Session> {
    const res = await fetch(`${serverUrl()}/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName }),
    });
    const body = (await res.json()) as GuestLoginResponse | { error: ApiError };
    if ('error' in body) throw new RequestError(body.error);
    const session = { token: body.token, user: { id: body.user.id, displayName: body.user.displayName, isGuest: true, avatar: null } };
    setSession(session);
    return session;
  }

  async preview(code: string): Promise<RoomPreview | null> {
    const res = await fetch(`${serverUrl()}/rooms/${encodeURIComponent(code)}`);
    return res.ok ? ((await res.json()) as RoomPreview) : null;
  }

  // ---- Socket --------------------------------------------------------------

  connect(): void {
    const session = useApp.getState().session;
    if (!session || this.socket) return;
    useApp.setState({ connection: 'connecting' });
    // the handshake is made again at each reconnect, with the latest on-screen state
    const socket = io(serverUrl(), {
      auth: (cb) => cb({ token: session.token, onScreen: this.onScreen }),
      transports: ['websocket'],
      reconnectionDelayMax: 4000,
    });
    this.socket = socket;

    socket.on('connect', () => {
      useApp.setState({ connection: 'online' });
      if (this.hadConnection) void this.rejoin();
      this.hadConnection = true;
      socialEvents.connected();
      void accountSettings.load(); // changes made elsewhere while we were away
    });
    socket.on('disconnect', () => useApp.setState({ connection: 'offline' }));
    socket.on('connect_error', (err) => {
      if (err.message === 'UNAUTHENTICATED') {
        this.disconnect();
        setSession(null);
      } else useApp.setState({ connection: 'offline' });
    });
    socket.on('room:state', (room: RoomSnapshot) => useApp.setState({ room }));
    socket.on('game:state', (game: GameSnapshot) => {
      useApp.setState({ game, clockOffset: game.serverTime - Date.now() });
      for (const l of this.gameListeners) l(game);
    });
    socket.on('room:closed', (info: { code: string; reason: 'closed' | 'abandoned' | 'kicked' }) => {
      useApp.setState({ closed: info });
    });
    socket.on('room:sticker', (info: { seat: 0 | 1 | 2 | 3; stickerId: StickerId }) => {
      const st = getSticker(info.stickerId);
      if (!st) return;
      const key = ++this.stickerKey;
      // one sticker per seat at a time: a new one replaces the old
      useApp.setState((s) => ({ stickers: [...s.stickers.filter((x) => x.seat !== info.seat), { key, seat: info.seat, stickerId: info.stickerId }] }));
      setTimeout(() => useApp.setState((s) => ({ stickers: s.stickers.filter((x) => x.key !== key) })), st.durationMs + 700);
    });
    socket.on('spectate:result', (info: { code: string; approved: boolean }) => {
      useApp.setState({ spectate: { code: info.code, status: info.approved ? 'approved' : 'denied' } });
    });
    // Phase 5b — friends and notifications (D34–D37)
    socket.on('friend:status', (info: { userId: string; status: PresenceStatus }) => socialEvents.status(info));
    socket.on('friends:changed', () => socialEvents.changed());
    socket.on('notify:new', (n: AppNotification) => socialEvents.added(n));
    socket.on('notify:removed', (info: { id: string }) => socialEvents.removed(info));
    socket.on('notify:read', () => socialEvents.read());
    socket.on('me:settings', (settings: AccountSettings) => accountSettings.received(settings));
  }

  /** After the session changes (signed in, new name or picture): reconnect with the new token. */
  reconnect(): void {
    if (!this.socket) return;
    this.disconnect();
    this.connect();
  }

  /** D53 — the app went to the background or came back; the browser tab was hidden or shown. */
  setOnScreen(onScreen: boolean): void {
    if (this.onScreen === onScreen) return;
    this.onScreen = onScreen;
    if (this.socket?.connected) this.socket.emit('client:screen', { onScreen });
  }

  /** Back in the foreground (phone apps, D47): reconnect at once instead of waiting for the next retry. */
  wake(): void {
    if (this.socket && !this.socket.connected) this.socket.connect();
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.hadConnection = false;
    useApp.setState({ connection: 'idle' });
  }

  onGame(listener: GameListener): () => void {
    this.gameListeners.add(listener);
    return () => this.gameListeners.delete(listener);
  }

  async request<T = unknown>(event: string, payload: unknown = {}): Promise<T> {
    if (!this.socket) throw new RequestError({ code: 'UNAUTHENTICATED', message: 'Not connected' });
    let res: Ack<T>;
    try {
      res = (await this.socket.timeout(8000).emitWithAck(event, payload)) as Ack<T>;
    } catch {
      throw new RequestError({ code: 'INTERNAL', message: 'No answer from the server' });
    }
    if (!res.ok) throw new RequestError(res.error);
    return res.data;
  }

  /** After a reconnect, take our seat back (or ask to watch again). */
  private async rejoin(): Promise<void> {
    const { room } = useApp.getState();
    if (!room) return;
    try {
      if (room.you.role === 'player') await this.request('room:join', { code: room.code });
      else if (room.you.role === 'spectator' || room.you.role === 'pendingSpectator') {
        await this.request('spectate:request', { code: room.code });
      }
    } catch {
      /* the room may be gone; screens react to room:closed */
    }
  }

  // ---- Convenience -----------------------------------------------------------

  act(action: ClientAction): Promise<unknown> {
    const seq = useApp.getState().game?.view.seq ?? 0;
    return this.request('game:action', { seq, action });
  }

  resetRoom(): void {
    useApp.setState({ room: null, game: null, spectate: null, closed: null, stickers: [] });
  }
}

export const client = new GameClient();
