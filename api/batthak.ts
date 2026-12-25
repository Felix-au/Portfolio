import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Redis } from '@upstash/redis';
import crypto from 'node:crypto';

export interface BatthakJob {
  id: string;
  character: string;
  requester: string;
  clientId: string;
  ipHash: string;
  status: 'queued' | 'drawing' | 'done' | 'failed';
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  imageUrl?: string;
  video60Url?: string;
  gif30Url?: string;
  gif15Url?: string;
  note?: string;
}

interface BatthakState {
  jobs: BatthakJob[];
  workerLastSeenAt: number | null;
  updatedAt: number;
}

const STATE_KEY = 'batthak:state';
const IMG_KEY_PREFIX = 'batthak:img:';
const MAX_ACTIVE_QUEUE = 15;
const MAX_COMPLETED_HISTORY = 30;
const MAX_CHARACTER_LEN = 60;
const MAX_REQUESTER_LEN = 24;
const WORKER_ONLINE_WINDOW_MS = 90_000;

const BLOCKED_PATTERNS: RegExp[] = [
  /\b(porn|porno|hentai|nsfw|nude|naked|boobs|tits|penis|dick|cock|pussy|vagina|cum|sex|sexy|erotic|fap|blowjob|handjob|rape|incest|bdsm|fetish)\b/i,
  /\b(nigger|nigga|faggot|kike|chink|retard|hitler|nazi|swastika)\b/i,
  /\b(kill yourself|kys|suicide|gore|behead)\b/i,
];

function getRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

function hashIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  return crypto.createHash('sha256').update(`batthak:${ip}`).digest('hex').slice(0, 16);
}

function isBlockedPrompt(text: string): boolean {
  return BLOCKED_PATTERNS.some((rx) => rx.test(text));
}

function sanitizeJobForPublic(job: BatthakJob, viewerClientId: string) {
  return {
    id: job.id,
    character: job.character,
    requester: job.requester,
    status: job.status,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    imageUrl: job.imageUrl,
    video60Url: job.video60Url,
    gif30Url: job.gif30Url,
    gif15Url: job.gif15Url,
    note: job.note,
    isMine: Boolean(viewerClientId && job.clientId === viewerClientId),
  };
}

async function readState(redis: Redis): Promise<BatthakState> {
  try {
    const parsed = await redis.get<Partial<BatthakState>>(STATE_KEY);
    if (parsed) {
      return {
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        workerLastSeenAt: typeof parsed.workerLastSeenAt === 'number' ? parsed.workerLastSeenAt : null,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
  } catch (err) {
    console.warn('[batthak] readState fallback to empty:', err instanceof Error ? err.message : err);
  }
  return { jobs: [], workerLastSeenAt: null, updatedAt: Date.now() };
}

async function writeState(redis: Redis, state: BatthakState): Promise<void> {
  const active = state.jobs.filter((j) => j.status === 'queued' || j.status === 'drawing');
  const finished = state.jobs
    .filter((j) => j.status === 'done' || j.status === 'failed')
    .sort((a, b) => (b.completedAt || b.createdAt) - (a.completedAt || a.createdAt))
    .slice(0, MAX_COMPLETED_HISTORY);

  const trimmed: BatthakState = {
    jobs: [...active, ...finished],
    workerLastSeenAt: state.workerLastSeenAt,
    updatedAt: Date.now(),
  };

  await redis.set(STATE_KEY, trimmed);
}

function isAuthorizedWorker(req: VercelRequest): boolean {
  const expected = process.env.BATTHAK_WORKER_SECRET;
  if (!expected) return false;
  const headerVal = req.headers['x-batthak-secret'];
  const provided = Array.isArray(headerVal) ? headerVal[0] : headerVal || '';
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const redis = getRedis();
  if (!redis) {
    return res.status(503).json({
      success: false,
      error: 'Upstash Redis is not configured (missing KV_REST_API_URL / UPSTASH_REDIS_REST_URL).',
    });
  }

  try {
    const action = typeof req.query.action === 'string' ? req.query.action : '';

    // GET /api/batthak?action=image&id=<jobId> -> serve stored PNG
    if (req.method === 'GET' && action === 'image') {
      const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (!id) return res.status(400).send('Missing id');
      const b64 = await redis.get<string>(`${IMG_KEY_PREFIX}${id}`);
      if (!b64) return res.status(404).send('Image not found');
      const buf = Buffer.from(b64, 'base64');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.status(200).send(buf);
    }

    res.setHeader('Cache-Control', 'no-store, max-age=0');

    // GET /api/batthak -> public queue & completed feed
    if (req.method === 'GET') {
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.slice(0, 64) : '';
      const state = await readState(redis);

      const current = state.jobs.find((j) => j.status === 'drawing') || null;
      const queue = state.jobs
        .filter((j) => j.status === 'queued')
        .sort((a, b) => a.createdAt - b.createdAt);
      const completed = state.jobs
        .filter((j) => j.status === 'done')
        .sort((a, b) => (b.completedAt || b.createdAt) - (a.completedAt || a.createdAt));

      const workerOnline =
        state.workerLastSeenAt !== null && Date.now() - state.workerLastSeenAt < WORKER_ONLINE_WINDOW_MS;

      return res.status(200).json({
        success: true,
        workerOnline,
        workerLastSeenAt: state.workerLastSeenAt,
        current: current ? sanitizeJobForPublic(current, clientId) : null,
        queue: queue.map((j, idx) => ({
          ...sanitizeJobForPublic(j, clientId),
          position: idx + 1,
        })),
        completed: completed.map((j) => sanitizeJobForPublic(j, clientId)),
        limits: {
          maxQueue: MAX_ACTIVE_QUEUE,
          maxCharacterLength: MAX_CHARACTER_LEN,
        },
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', ['GET', 'POST']);
      return res.status(405).json({ success: false, error: `Method ${req.method} Not Allowed` });
    }

    // Worker-only actions: heartbeat, claim, complete
    if (action === 'heartbeat' || action === 'claim' || action === 'complete') {
      if (!isAuthorizedWorker(req)) {
        return res.status(401).json({ success: false, error: 'Unauthorized worker secret' });
      }

      const state = await readState(redis);
      state.workerLastSeenAt = Date.now();

      if (action === 'heartbeat') {
        await writeState(redis, state);
        const current = state.jobs.find((j) => j.status === 'drawing') || null;
        const queued = state.jobs
          .filter((j) => j.status === 'queued')
          .sort((a, b) => a.createdAt - b.createdAt);
        return res.status(200).json({
          success: true,
          current,
          queuedCount: queued.length,
          nextQueued: queued[0] || null,
        });
      }

      if (action === 'claim') {
        let activeJob = state.jobs.find((j) => j.status === 'drawing') || null;
        if (!activeJob) {
          const nextQueued = state.jobs
            .filter((j) => j.status === 'queued')
            .sort((a, b) => a.createdAt - b.createdAt)[0];
          if (nextQueued) {
            nextQueued.status = 'drawing';
            nextQueued.startedAt = Date.now();
            activeJob = nextQueued;
          }
        }
        await writeState(redis, state);
        const remainingQueued = state.jobs.filter((j) => j.status === 'queued').length;
        return res.status(200).json({
          success: true,
          job: activeJob,
          remainingQueued,
        });
      }

      if (action === 'complete') {
        const { jobId, imageBase64, video60Url, gif30Url, gif15Url, note, status } = req.body || {};
        if (!jobId || typeof jobId !== 'string') {
          return res.status(400).json({ success: false, error: 'Missing jobId' });
        }
        const job = state.jobs.find((j) => j.id === jobId);
        if (!job) {
          return res.status(404).json({ success: false, error: 'Job not found' });
        }

        if (typeof imageBase64 === 'string' && imageBase64.length > 0) {
          const cleanB64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
          await redis.set(`${IMG_KEY_PREFIX}${job.id}`, cleanB64, { ex: 60 * 60 * 24 * 14 });
          job.imageUrl = `/api/batthak?action=image&id=${encodeURIComponent(job.id)}`;
        }

        if (typeof video60Url === 'string' && video60Url.startsWith('https://')) {
          job.video60Url = video60Url.trim();
        }
        if (typeof gif30Url === 'string' && gif30Url.startsWith('https://')) {
          job.gif30Url = gif30Url.trim();
        }
        if (typeof gif15Url === 'string' && gif15Url.startsWith('https://')) {
          job.gif15Url = gif15Url.trim();
        }

        job.status = status === 'failed' ? 'failed' : 'done';
        job.completedAt = Date.now();
        if (typeof note === 'string' && note.trim()) {
          job.note = note.trim().slice(0, 200);
        }

        await writeState(redis, state);
        return res.status(200).json({ success: true, job });
      }
    }

    // Public POST /api/batthak -> enqueue a new character
    const { character, requester, clientId } = req.body || {};
    const cleanCharacter = typeof character === 'string' ? character.trim().replace(/\s+/g, ' ') : '';
    const cleanRequester =
      typeof requester === 'string' && requester.trim()
        ? requester.trim().slice(0, MAX_REQUESTER_LEN)
        : 'Visitor';
    const cleanClientId =
      typeof clientId === 'string' && clientId.trim()
        ? clientId.trim().slice(0, 64)
        : crypto.randomUUID();

    if (cleanCharacter.length < 2 || cleanCharacter.length > MAX_CHARACTER_LEN) {
      return res.status(400).json({
        success: false,
        error: `Character name must be between 2 and ${MAX_CHARACTER_LEN} characters.`,
      });
    }

    if (isBlockedPrompt(cleanCharacter) || isBlockedPrompt(cleanRequester)) {
      return res.status(400).json({
        success: false,
        error: 'Keep it family-friendly! Please name a safe character for Batthak to draw.',
      });
    }

    const state = await readState(redis);
    const activeJobs = state.jobs.filter((j) => j.status === 'queued' || j.status === 'drawing');

    if (activeJobs.length >= MAX_ACTIVE_QUEUE) {
      return res.status(429).json({
        success: false,
        error: `Batthak's easel is full right now (${MAX_ACTIVE_QUEUE}/${MAX_ACTIVE_QUEUE} in queue). Try again in a moment!`,
      });
    }

    const ipHash = hashIp(req);
    const existingMine = activeJobs.find(
      (j) => j.clientId === cleanClientId || (ipHash !== hashIp({ headers: {} } as VercelRequest) && j.ipHash === ipHash)
    );
    if (existingMine) {
      return res.status(429).json({
        success: false,
        error: `You already have "${existingMine.character}" in the queue! Wait for Batthak to finish it before adding another.`,
        existingJob: sanitizeJobForPublic(existingMine, cleanClientId),
      });
    }

    const newJob: BatthakJob = {
      id: `btk_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      character: cleanCharacter,
      requester: cleanRequester,
      clientId: cleanClientId,
      ipHash,
      status: 'queued',
      createdAt: Date.now(),
    };

    state.jobs.push(newJob);
    await writeState(redis, state);

    const queuedAfter = state.jobs
      .filter((j) => j.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt);
    const position = queuedAfter.findIndex((j) => j.id === newJob.id) + 1;

    return res.status(201).json({
      success: true,
      job: {
        ...sanitizeJobForPublic(newJob, cleanClientId),
        position,
      },
      position,
    });
  } catch (error) {
    console.error('Error in /api/batthak:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error in Batthak queue API.',
    });
  }
}
