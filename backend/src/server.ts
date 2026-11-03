import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import http from 'node:http';
import path from 'node:path';
import { Server, Socket } from 'socket.io';
import { Pool, PoolClient } from 'pg';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const port = Number(process.env.PORT || 3000);
function parseSafeInteger(name: string, fallback: number, min: number): number {
  const raw = process.env[name];
  const value = raw === undefined || raw.trim() === ''
    ? fallback
    : Number(raw);

  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error(`${name} must be a safe integer >= ${min}`);
  }

  return value;
}

const startingCredits = parseSafeInteger('DEMO_STARTING_CREDITS', 1000, 0);
const stake = parseSafeInteger('DEMO_STAKE', 10, 1);

function safeDbInteger(value: unknown, field: string): number {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${field} is outside JavaScript safe integer range`);
  }

  return parsed;
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

if (!getApps().length) {
  const credentialFile = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  const raw = credentialFile
    ? readFileSync(credentialFile, 'utf8')
    : process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!raw) {
    throw new Error(
      'Configure FIREBASE_SERVICE_ACCOUNT_FILE or FIREBASE_SERVICE_ACCOUNT_JSON.'
    );
  }

  initializeApp({ credential: cert(JSON.parse(raw)) });
}
const pool = new Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '16kb' }));
app.get('/health', (_req, res) => res.json({ ok: true, mode: 'demo-credits' }));
app.get('/config.js', (_req, res) => {
  res.type('application/javascript').send(`window.APP_CONFIG=${JSON.stringify({apiKey:process.env.FIREBASE_API_KEY,authDomain:process.env.FIREBASE_AUTH_DOMAIN,projectId:process.env.FIREBASE_PROJECT_ID,appId:process.env.FIREBASE_APP_ID})};`);
});
app.use(express.static(path.join(__dirname, '../public')));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, credentials: false }, maxHttpBufferSize: 1e4 });

type User = { uid: string; name: string; balance: number };
type Game = { id: string; a: User; b: User; moves: Map<string, { move: Move; nonce: string; commitment: string }>; done: boolean };
type Move = 'rock' | 'paper' | 'scissors';
const validMove = z.enum(['rock','paper','scissors']);
const queue: User[] = [];
const activeUsers = new Set<string>();
const socketByUid = new Map<string, string>();
const games = new Map<string, Game>();
const reconnectTimers = new Map<
  string,
  { matchId: string; timer: ReturnType<typeof setTimeout> }
>();
const RECONNECT_GRACE_MS = 30_000;

function clearReconnectTimer(uid: string) {
  const pending = reconnectTimers.get(uid);
  if (pending) {
    clearTimeout(pending.timer);
    reconnectTimers.delete(uid);
  }
}

function clearGameReconnectTimers(game: Game) {
  clearReconnectTimer(game.a.uid);
  clearReconnectTimer(game.b.uid);
}

function opponentOf(game: Game, uid: string): User {
  return game.a.uid === uid ? game.b : game.a;
}

// Limitación de frecuencia por conexión y tipo de evento.
const eventWindows = new Map<string, Map<string, number[]>>();

function allowSocketEvent(
  socket: Socket,
  eventName: string,
  maxEvents: number,
  windowMs = 10_000
): boolean {
  const user = socket.data.user as User;
  if (socketByUid.get(user.uid) !== socket.id) return false;

  const now = Date.now();
  let perEvent = eventWindows.get(socket.id);
  if (!perEvent) {
    perEvent = new Map<string, number[]>();
    eventWindows.set(socket.id, perEvent);
  }

  const recent = (perEvent.get(eventName) ?? [])
    .filter((time) => now - time < windowMs);

  if (recent.length >= maxEvents) {
    perEvent.set(eventName, recent);
    socket.emit('game_error', {
      message: 'Demasiadas solicitudes. Espera unos segundos.'
    });
    return false;
  }

  recent.push(now);
  perEvent.set(eventName, recent);
  return true;
}

const hashMove = (move: Move, nonce: string) => createHash('sha256').update(`${move}:${nonce}`).digest('hex');
const equalHex = (a: string, b: string) => { try { const x=Buffer.from(a,'hex'), y=Buffer.from(b,'hex'); return x.length===y.length && timingSafeEqual(x,y); } catch { return false; } };

async function getUser(uid: string, name: string): Promise<User> {
  const r = await pool.query(
    `INSERT INTO app_users(firebase_uid,display_name,demo_balance) VALUES($1,$2,$3)
     ON CONFLICT(firebase_uid) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=now()
     RETURNING firebase_uid,display_name,demo_balance`, [uid, name.slice(0,60) || 'Player', startingCredits]);
  return {
    uid: r.rows[0].firebase_uid,
    name: r.rows[0].display_name,
    balance: safeDbInteger(r.rows[0].demo_balance, 'demo_balance')
  };
}
async function balance(uid: string) {
  const r = await pool.query('SELECT demo_balance FROM app_users WHERE firebase_uid=$1',[uid]);
  if (!r.rowCount) throw new Error('USER_NOT_FOUND');
  return safeDbInteger(r.rows[0].demo_balance, 'demo_balance');
}
async function finishGame(game: Game) {
  if (game.done || game.moves.size !== 2) return;

  game.done = true;

  const ma = game.moves.get(game.a.uid)!;
  const mb = game.moves.get(game.b.uid)!;
  const result = decide(ma.move, mb.move);
  const winnerUid =
    result === 'a' ? game.a.uid :
    result === 'b' ? game.b.uid : null;

  let client: PoolClient | undefined;
  let commitAttempted = false;
  let committed = false;
  let uncertainCommit = false;
  let resultPayload: any;

  try {
    client = await pool.connect();
    await client.query('BEGIN');

    const matchResult = await client.query(
      `SELECT player_a, player_b, stake, status
       FROM matches WHERE id=$1 FOR UPDATE`,
      [game.id]
    );

    if (matchResult.rowCount !== 1) throw new Error('MATCH_NOT_FOUND');

    const match = matchResult.rows[0];
    const matchStake = Number(match.stake);

    if (
      match.status !== 'playing' ||
      match.player_a !== game.a.uid ||
      match.player_b !== game.b.uid ||
      !Number.isSafeInteger(matchStake) ||
      matchStake <= 0
    ) {
      throw new Error('MATCH_STATE_INVALID');
    }

    const locked = await client.query(
      `SELECT firebase_uid, demo_balance
       FROM app_users
       WHERE firebase_uid = ANY($1::text[])
       ORDER BY firebase_uid
       FOR UPDATE`,
      [[game.a.uid, game.b.uid]]
    );

    if (locked.rowCount !== 2) throw new Error('PLAYER_MISSING');

    const balances = new Map(
      locked.rows.map((row: any) => [
        row.firebase_uid,
        safeDbInteger(row.demo_balance, 'demo_balance')
      ])
    );

    if (
      (balances.get(game.a.uid) ?? 0) < matchStake ||
      (balances.get(game.b.uid) ?? 0) < matchStake
    ) {
      throw new Error('INSUFFICIENT_CREDITS');
    }

    let deltaA = 0;
    let deltaB = 0;

    if (result === 'a') {
      deltaA = matchStake;
      deltaB = -matchStake;
    } else if (result === 'b') {
      deltaA = -matchStake;
      deltaB = matchStake;
    }

    const newBalanceA = (balances.get(game.a.uid) ?? -1) + deltaA;
    const newBalanceB = (balances.get(game.b.uid) ?? -1) + deltaB;

    if (
      !Number.isSafeInteger(newBalanceA) || newBalanceA < 0 ||
      !Number.isSafeInteger(newBalanceB) || newBalanceB < 0
    ) {
      throw new Error('RESULTING_BALANCE_INVALID');
    }

    const updatedA = await client.query(
      `UPDATE app_users
       SET demo_balance = demo_balance + $2, updated_at = now()
       WHERE firebase_uid = $1
       RETURNING demo_balance`,
      [game.a.uid, deltaA]
    );

    const updatedB = await client.query(
      `UPDATE app_users
       SET demo_balance = demo_balance + $2, updated_at = now()
       WHERE firebase_uid = $1
       RETURNING demo_balance`,
      [game.b.uid, deltaB]
    );

    if (updatedA.rowCount !== 1 || updatedB.rowCount !== 1) {
      throw new Error('BALANCE_UPDATE_FAILED');
    }

    const updatedMatch = await client.query(
      `UPDATE matches
       SET move_a=$2, move_b=$3, commitment_a=$4, commitment_b=$5,
           winner_uid=$6, status='finished', finished_at=now()
       WHERE id=$1 AND status='playing'`,
      [game.id, ma.move, mb.move, ma.commitment, mb.commitment, winnerUid]
    );

    if (updatedMatch.rowCount !== 1) {
      throw new Error('MATCH_FINALIZATION_FAILED');
    }

    await client.query(
      `INSERT INTO demo_ledger
       (firebase_uid, match_id, delta, reason)
       VALUES ($1,$2,$3,$4),($5,$2,$6,$7)`,
      [
        game.a.uid, game.id, deltaA, 'demo_match',
        game.b.uid, deltaB, 'demo_match'
      ]
    );

    commitAttempted = true;
    await client.query('COMMIT');
    committed = true;

    resultPayload = {
      matchId: game.id,
      moves: {
        [game.a.uid]: ma.move,
        [game.b.uid]: mb.move
      },
      commitments: {
        [game.a.uid]: ma.commitment,
        [game.b.uid]: mb.commitment
      },
      nonces: {
        [game.a.uid]: ma.nonce,
        [game.b.uid]: mb.nonce
      },
      winnerUid,
      outcome: result === 'draw' ? 'draw' : 'decided',
      stake: matchStake,
      balances: {
        [game.a.uid]: safeDbInteger(updatedA.rows[0].demo_balance, 'updated_balance_a'),
        [game.b.uid]: safeDbInteger(updatedB.rows[0].demo_balance, 'updated_balance_b')
      }
    };
  } catch (error) {
    if (commitAttempted) {
      uncertainCommit = true;

      if (client) {
        client.release();
        client = undefined;
      }

      try {
        const verification = await pool.query(
          `SELECT m.status, m.player_a, m.player_b,
                  m.move_a, m.move_b, m.commitment_a, m.commitment_b,
                  m.winner_uid, m.stake,
                  (SELECT COUNT(*)::int FROM demo_ledger l
                   WHERE l.match_id=m.id) AS ledger_count,
                  (SELECT COUNT(*)::int FROM demo_ledger l
                   WHERE l.match_id=m.id
                     AND l.firebase_uid IN ($2,$3)) AS participant_count,
                  (SELECT COALESCE(SUM(l.delta),0)::bigint
                   FROM demo_ledger l WHERE l.match_id=m.id) AS ledger_sum,
                  (SELECT l.delta FROM demo_ledger l
                   WHERE l.match_id=m.id AND l.firebase_uid=$2
                     AND l.reason='demo_match') AS ledger_delta_a,
                  (SELECT l.delta FROM demo_ledger l
                   WHERE l.match_id=m.id AND l.firebase_uid=$3
                     AND l.reason='demo_match') AS ledger_delta_b
           FROM matches m WHERE m.id=$1`,
          [game.id, game.a.uid, game.b.uid]
        );

        const row = verification.rows[0];

        if (
          row &&
          row.status === 'playing' &&
          Number(row.ledger_count) === 0 &&
          Number(row.participant_count) === 0
        ) {
          // PostgreSQL confirma que el COMMIT no se aplicó.
          // La reconexión podrá volver a ejecutar finishGame().
          game.done = false;
        }

        const verifiedStake = Number(row?.stake);
        const expectedDeltaA =
          result === 'a' ? verifiedStake :
          result === 'b' ? -verifiedStake : 0;
        const expectedDeltaB = -expectedDeltaA;

        if (
          row &&
          row.status === 'finished' &&
          row.player_a === game.a.uid &&
          row.player_b === game.b.uid &&
          row.move_a === ma.move &&
          row.move_b === mb.move &&
          row.commitment_a === ma.commitment &&
          row.commitment_b === mb.commitment &&
          row.winner_uid === winnerUid &&
          Number.isSafeInteger(verifiedStake) && verifiedStake > 0 &&
          Number(row.ledger_count) === 2 &&
          Number(row.participant_count) === 2 &&
          Number(row.ledger_sum) === 0 &&
          Number(row.ledger_delta_a) === expectedDeltaA &&
          Number(row.ledger_delta_b) === expectedDeltaB
        ) {
          const currentBalances = await pool.query(
            `SELECT firebase_uid, demo_balance
             FROM app_users
             WHERE firebase_uid=ANY($1::text[])`,
            [[game.a.uid, game.b.uid]]
          );

          if (currentBalances.rowCount === 2) {
            const verifiedBalances = new Map(
              currentBalances.rows.map((r: any) => [
                r.firebase_uid,
                safeDbInteger(r.demo_balance, 'verified_balance')
              ])
            );

            resultPayload = {
              matchId: game.id,
              moves: {
                [game.a.uid]: ma.move,
                [game.b.uid]: mb.move
              },
              commitments: {
                [game.a.uid]: ma.commitment,
                [game.b.uid]: mb.commitment
              },
              nonces: {
                [game.a.uid]: ma.nonce,
                [game.b.uid]: mb.nonce
              },
              winnerUid,
              outcome: result === 'draw' ? 'draw' : 'decided',
              stake: Number(row.stake),
              balances: {
                [game.a.uid]: verifiedBalances.get(game.a.uid),
                [game.b.uid]: verifiedBalances.get(game.b.uid)
              }
            };

            committed = true;
          }
        }
      } catch (verificationError) {
        console.error(
          'No se pudo verificar el COMMIT de la partida:',
          game.id,
          verificationError
        );
      }
    } else {
      if (client) {
        await client.query('ROLLBACK').catch(() => {});
      }
    }

    if (!committed) {
      console.error(
        'Liquidación pendiente de verificación:',
        game.id,
        error
      );

      if (!uncertainCommit) game.done = false;

      for (const uid of [game.a.uid, game.b.uid]) {
        const sid = socketByUid.get(uid);
        if (sid) {
          io.to(sid).emit('game_error', {
            message: 'No se pudo confirmar la liquidación. No vuelvas a jugar esta partida; se requiere verificar su estado.'
          });
        }
      }
      return;
    }
  } finally {
    if (client) client.release();
  }

  if (!committed || !resultPayload) return;

  for (const uid of [game.a.uid, game.b.uid]) {
    const sid = socketByUid.get(uid);
    if (sid) io.to(sid).emit('match_result', resultPayload);
  }

  clearGameReconnectTimers(game);
  game.moves.clear();
  games.delete(game.id);
  activeUsers.delete(game.a.uid);
  activeUsers.delete(game.b.uid);
}

function decide(a: Move,b: Move): 'a'|'b'|'draw' {
  if (a===b) return 'draw';
  if ((a==='rock'&&b==='scissors')||(a==='paper'&&b==='rock')||(a==='scissors'&&b==='paper')) return 'a';
  return 'b';
}

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) return next(new Error('AUTH_REQUIRED'));
    const decoded = await getAuth().verifyIdToken(token, true);
    const user = await getUser(decoded.uid, decoded.name || decoded.email?.split('@')[0] || 'Player');
    socket.data.user = user;
    next();
    } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    console.error(
      '[AUTH_DEBUG]',
      JSON.stringify({
        code: error?.code ?? 'UNKNOWN',
        message: error?.message ?? 'Sin mensaje'
      })
    );
    next(new Error('AUTH_INVALID'));
  }
});

io.on('connection', (socket: Socket) => {
  const user = socket.data.user as User;
  const previousSocketId = socketByUid.get(user.uid);

  // Si el usuario estaba esperando rival, la nueva sesión reinicia esa espera.
  const queuedIndex = queue.findIndex((queued) => queued.uid === user.uid);
  if (queuedIndex >= 0) {
    queue.splice(queuedIndex, 1);
    activeUsers.delete(user.uid);
  }

  socketByUid.set(user.uid, socket.id);

  // La sesión anterior deja de ser válida para enviar eventos.
  if (previousSocketId && previousSocketId !== socket.id) {
    io.sockets.sockets.get(previousSocketId)?.disconnect(true);
  }

  socket.emit('connected',{user,stake,mode:'demo-credits'});

  // Recupera una partida activa sin revelar el movimiento del oponente.
  const activeGame = [...games.values()].find(
    (game) => !game.done &&
      (game.a.uid === user.uid || game.b.uid === user.uid)
  );
  if (activeGame) {
    const wasReconnecting = reconnectTimers.has(user.uid);
    clearReconnectTimer(user.uid);
    const rival = opponentOf(activeGame, user.uid);
    const ownMove = activeGame.moves.get(user.uid);
    const rivalLocked = activeGame.moves.has(rival.uid);

    socket.emit('match_resumed', {
      matchId: activeGame.id,
      opponent: { name: rival.name },
      stake,
      locked: Boolean(ownMove),
      ownMove: ownMove?.move ?? null,
      opponentLocked: rivalLocked
    });

    const rivalSid = socketByUid.get(rival.uid);
    if (wasReconnecting && rivalSid) {
      io.to(rivalSid).emit('opponent_reconnected', {
        matchId: activeGame.id
      });
    }

    if (activeGame.moves.size === 2) {
      void finishGame(activeGame);
    }
  }
  socket.on('get_me', async () => {
    if (!allowSocketEvent(socket, 'get_me', 10)) return;
    try {
      socket.emit('me',{user:{...user,balance:await balance(user.uid)}});
    } catch {}
  });
  socket.on('join_queue', async () => {
    if (!allowSocketEvent(socket, 'join_queue', 5)) return;
    if (socketByUid.get(user.uid) !== socket.id) return;

    if (activeUsers.has(user.uid)) {
      socket.emit('game_error', {
        message: 'Ya estás en una partida o en cola.'
      });
      return;
    }

    // Reserva el usuario antes de cualquier operación asíncrona.
    activeUsers.add(user.uid);

    let opponent: User | undefined;
    let opponentSocketId: string | undefined;
    let game: Game | undefined;
    let matchInserted = false;

    try {
      const currentBalance = await balance(user.uid);

      if (socketByUid.get(user.uid) !== socket.id) {
        activeUsers.delete(user.uid);
        return;
      }

      if (currentBalance < stake) {
        activeUsers.delete(user.uid);
        socket.emit('game_error', {
          message: 'No tienes créditos de prueba suficientes.'
        });
        return;
      }

      const idx = queue.findIndex((queued) =>
        queued.uid !== user.uid &&
        activeUsers.has(queued.uid) &&
        socketByUid.has(queued.uid) &&
        ![...games.values()].some((g) =>
          !g.done && (g.a.uid === queued.uid || g.b.uid === queued.uid)
        )
      );

      if (idx < 0) {
        if (!queue.some((queued) => queued.uid === user.uid)) {
          queue.push(user);
        }
        socket.emit('queue_waiting', { message: 'Buscando rival…' });
        return;
      }

      opponent = queue.splice(idx, 1)[0];
      opponentSocketId = socketByUid.get(opponent.uid);

      if (!opponentSocketId) {
        activeUsers.delete(opponent.uid);
        queue.push(user);
        socket.emit('queue_waiting', { message: 'Buscando rival…' });
        return;
      }

      const opponentBalance = await balance(opponent.uid);

      // La sesión de quien inició la búsqueda puede haber sido reemplazada.
      if (socketByUid.get(user.uid) !== socket.id) {
        activeUsers.delete(user.uid);

        if (
          socketByUid.get(opponent.uid) === opponentSocketId &&
          !queue.some((queued) => queued.uid === opponent!.uid)
        ) {
          activeUsers.add(opponent.uid);
          queue.unshift(opponent);
        } else {
          activeUsers.delete(opponent.uid);
        }
        return;
      }

      // No emparejar con una sesión del rival que ya no sea la vigente.
      if (socketByUid.get(opponent.uid) !== opponentSocketId) {
        activeUsers.delete(opponent.uid);
        queue.push(user);
        socket.emit('queue_waiting', { message: 'Buscando rival…' });
        return;
      }

      if (opponentBalance < stake) {
        activeUsers.delete(opponent.uid);
        queue.push(user);
        socket.emit('queue_waiting', { message: 'Buscando rival…' });
        return;
      }

      const id = randomUUID();
      const createdGame: Game = {
        id,
        a: opponent,
        b: user,
        moves: new Map(),
        done: false
      };

      // Primero persiste la partida; solo después la publica en memoria.
      await pool.query(
        "INSERT INTO matches(id,player_a,player_b,stake,status) VALUES($1,$2,$3,$4,'playing')",
        [id, createdGame.a.uid, createdGame.b.uid, stake]
      );
      matchInserted = true;

      game = createdGame;
      games.set(id, createdGame);

      for (const player of [createdGame.a, createdGame.b]) {
        const sid = socketByUid.get(player.uid);
        if (sid) {
          io.to(sid).emit('match_found', {
            matchId: id,
            opponent: {
              name: player.uid === createdGame.a.uid
                ? createdGame.b.name
                : createdGame.a.name
            },
            stake,
            commitmentProtocol: 'sha256(move:nonce)'
          });
        }
      }
    } catch (error) {
      console.error('No se pudo completar el emparejamiento:', error);

      if (game && matchInserted) {
        let cancellationConfirmed = false;

        try {
          const cancellation = await pool.query(
            `UPDATE matches
             SET status='cancelled', finished_at=now()
             WHERE id=$1 AND status='playing'
             RETURNING id`,
            [game.id]
          );

          cancellationConfirmed = cancellation.rowCount === 1;

          if (!cancellationConfirmed) {
            const statusResult = await pool.query(
              'SELECT status FROM matches WHERE id=$1',
              [game.id]
            );
            cancellationConfirmed =
              statusResult.rows[0]?.status === 'cancelled';
          }
        } catch (cancelError) {
          console.error(
            'No se pudo confirmar la cancelación de la partida:',
            game.id,
            cancelError
          );
        }

        if (cancellationConfirmed) {
          game.done = true;
          clearGameReconnectTimers(game);
          game.moves.clear();
          games.delete(game.id);
          activeUsers.delete(game.a.uid);
          activeUsers.delete(game.b.uid);
        } else {
          // Mantener la partida y los usuarios reservados.
          // No permitir otro emparejamiento mientras su estado sea incierto.
          games.set(game.id, game);
          activeUsers.add(game.a.uid);
          activeUsers.add(game.b.uid);
          console.error(
            'Partida retenida en memoria: cancelación no confirmada.',
            game.id
          );
        }
      } else {
        activeUsers.delete(user.uid);

        // Si falló el emparejamiento, devolver al rival a la cola
        // cuando su sesión siga vigente.
        if (opponent) {
          if (
            opponentSocketId &&
            socketByUid.get(opponent.uid) === opponentSocketId &&
            !queue.some((queued) => queued.uid === opponent!.uid)
          ) {
            activeUsers.add(opponent.uid);
            queue.unshift(opponent);
          } else {
            activeUsers.delete(opponent.uid);
          }
        }
      }

      if (socketByUid.get(user.uid) === socket.id) {
        socket.emit('game_error', {
          message: 'No se pudo entrar a la cola. Inténtalo de nuevo.'
        });
      }
    }
  });
  socket.on('play_move', async (payload: unknown) => {
    if (!allowSocketEvent(socket, 'play_move', 5)) return;
    const parsed = z.object({matchId:z.string().uuid(),move:validMove,nonce:z.string().min(16).max(128)}).safeParse(payload);
    if (!parsed.success) return socket.emit('game_error',{message:'Movimiento inválido.'});
    const {matchId,move,nonce}=parsed.data;
    const game=games.get(matchId);
    if (!game || game.done || (game.a.uid!==user.uid && game.b.uid!==user.uid)) return socket.emit('game_error',{message:'La partida no está disponible.'});
    if (game.moves.has(user.uid)) return socket.emit('game_error',{message:'Ya registraste tu movimiento.'});
    const commitment=hashMove(move,nonce);
    game.moves.set(user.uid,{move,nonce,commitment});
    socket.emit('move_locked',{matchId,commitment,message:'Movimiento registrado; se revelará cuando ambos hayan elegido.'});
    const otherUid=game.a.uid===user.uid?game.b.uid:game.a.uid;
    const otherSid=socketByUid.get(otherUid);
    if (otherSid) io.to(otherSid).emit('opponent_locked');
    if (game.moves.size===2) await finishGame(game);
  });
  socket.on('leave_queue', () => {
    if (!allowSocketEvent(socket, 'leave_queue', 5)) return;

    const i = queue.findIndex((u) => u.uid === user.uid);

    // Solo liberar el estado si el usuario estaba realmente en la cola.
    if (i >= 0) {
      queue.splice(i, 1);

      const inGame = [...games.values()].some(
        (game) => !game.done &&
          (game.a.uid === user.uid || game.b.uid === user.uid)
      );

      if (!inGame) activeUsers.delete(user.uid);
    }

    socket.emit('queue_left');
  });
  socket.on('disconnect', () => {
  eventWindows.delete(socket.id);

  if (socketByUid.get(user.uid) !== socket.id) return;
  socketByUid.delete(user.uid);

  const i = queue.findIndex(u => u.uid === user.uid);
  if (i >= 0) {
    queue.splice(i, 1);
    activeUsers.delete(user.uid);
  }

  const game = [...games.values()].find(
    candidate =>
      !candidate.done &&
      (candidate.a.uid === user.uid || candidate.b.uid === user.uid)
  );

  if (!game) return;

  clearReconnectTimer(user.uid);

  const rival = opponentOf(game, user.uid);
  const rivalSid = socketByUid.get(rival.uid);

  if (rivalSid) {
    io.to(rivalSid).emit('opponent_disconnected', {
      matchId: game.id,
      timeoutMs: RECONNECT_GRACE_MS
    });
  }

  const timer = setTimeout(async () => {
    const pending = reconnectTimers.get(user.uid);
    if (!pending || pending.timer !== timer) return;

    reconnectTimers.delete(user.uid);

    if (socketByUid.has(user.uid)) return;

    const currentGame = games.get(game.id);
    if (currentGame !== game || game.done) return;

    try {
      const cancellation = await pool.query(
        `UPDATE matches
         SET status='cancelled', finished_at=now()
         WHERE id=$1 AND status='playing'
         RETURNING id`,
        [game.id]
      );

      let cancelled = cancellation.rowCount === 1;

      if (!cancelled) {
        const statusResult = await pool.query(
          'SELECT status FROM matches WHERE id=$1',
          [game.id]
        );

        cancelled = statusResult.rows[0]?.status === 'cancelled';
      }

      if (!cancelled) {
        const currentRivalSid = socketByUid.get(rival.uid);
        if (currentRivalSid) {
          io.to(currentRivalSid).emit('game_error', {
            message: 'No se pudo confirmar la cancelación de la partida. El estado requiere verificación.'
          });
        }
        return;
      }

      game.done = true;
      clearGameReconnectTimers(game);
      game.moves.clear();
      games.delete(game.id);
      activeUsers.delete(game.a.uid);
      activeUsers.delete(game.b.uid);

      const currentRivalSid = socketByUid.get(rival.uid);
      if (currentRivalSid) {
        io.to(currentRivalSid).emit('match_cancelled', {
          matchId: game.id,
          reason: 'opponent_disconnected'
        });
      }
    } catch (error) {
      console.error(
        'No se pudo confirmar la cancelación por desconexión:',
        game.id,
        error
      );

      const currentRivalSid = socketByUid.get(rival.uid);
      if (currentRivalSid) {
        io.to(currentRivalSid).emit('game_error', {
          message: 'No se pudo confirmar la cancelación. La partida queda pendiente de verificación.'
        });
      }
    }
  }, RECONNECT_GRACE_MS);

  reconnectTimers.set(user.uid, {
    matchId: game.id,
    timer
  });
});
});


async function reconcilePendingMatches(): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Serializa las reconciliaciones de instancias que utilicen esta clave.
    await client.query('SELECT pg_advisory_xact_lock($1)', [724190261]);

    // Detectar partidas pendientes con movimientos contables.
    const anomalies = await client.query(`
      SELECT m.id, COUNT(l.id)::int AS ledger_rows,
             COALESCE(SUM(l.delta), 0)::text AS ledger_sum
      FROM matches m
      JOIN demo_ledger l ON l.match_id = m.id
      WHERE m.status = 'playing'
      GROUP BY m.id
      ORDER BY m.created_at
    `);

    if (anomalies.rowCount && anomalies.rowCount > 0) {
      console.error(
        'ANOMALÍAS CRÍTICAS: partidas playing con movimientos en ledger:',
        anomalies.rows
      );
      throw new Error(
        'Hay partidas con movimientos contables pendientes de revisión manual.'
      );
    }

    // Solo cancelar partidas pendientes que no tengan movimientos contables.
    const cancelled = await client.query(`
      UPDATE matches m
      SET status = 'cancelled', finished_at = now()
      WHERE m.status = 'playing'
        AND NOT EXISTS (
          SELECT 1
          FROM demo_ledger l
          WHERE l.match_id = m.id
        )
      RETURNING m.id
    `);

    await client.query('COMMIT');

    console.log(
      `Recuperación completada: ${cancelled.rowCount ?? 0} partidas pendientes canceladas.`
    );

    if (anomalies.rowCount) {
      console.error(
        `ATENCIÓN: ${anomalies.rowCount} partidas requieren revisión manual.`
      );
    }
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('Error durante rollback de recuperación:', rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function startServer(): Promise<void> {
  try {
    await reconcilePendingMatches();

    server.listen(port, '0.0.0.0', () => {
      console.log(`BTC RPS Arena listening on ${port}; demo credits only`);
    });
  } catch (error) {
    console.error('No se pudo completar la recuperación inicial. Servidor no iniciado:', error);
    await pool.end();
    process.exitCode = 1;
  }
}

void startServer();
