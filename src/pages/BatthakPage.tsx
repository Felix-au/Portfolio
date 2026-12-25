import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, BellOff, Download, Paintbrush, Send, Sparkles, Clock, X, Film, Image as ImageIcon } from 'lucide-react';
import styles from './BatthakPage.module.css';

interface PublicJob {
  id: string;
  character: string;
  requester: string;
  status: 'queued' | 'drawing' | 'done' | 'failed';
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  imageUrl?: string;
  video60Url?: string;
  gif30Url?: string;
  gif15Url?: string;
  note?: string;
  isMine?: boolean;
  position?: number;
}

type MediaTab = 'png' | 'video60' | 'gif30' | 'gif15';

interface BatthakApiResponse {
  success: boolean;
  workerOnline: boolean;
  workerLastSeenAt: number | null;
  current: PublicJob | null;
  queue: PublicJob[];
  completed: PublicJob[];
  limits?: {
    maxQueue: number;
    maxCharacterLength: number;
  };
}

const SUGGESTIONS = ['Iron Man', 'Magneto', 'Spider-Man', 'Wolverine', 'Pikachu', 'Batman'];
const CLIENT_ID_KEY = 'batthak_client_id';
const NAME_KEY = 'batthak_requester_name';
const NOTIFY_KEY = 'batthak_notify_enabled';
const WATCHED_JOBS_KEY = 'batthak_watched_jobs';

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const created =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_KEY, created);
    return created;
  } catch {
    return `c_${Date.now().toString(36)}`;
  }
}

function playDoneChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.3);
    });
  } catch {
    // Ignore autoplay restrictions
  }
}

function formatTime(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const BatthakPage: React.FC = () => {
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [requester, setRequester] = useState<string>(() => {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [character, setCharacter] = useState('');
  const [data, setData] = useState<BatthakApiResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [lightboxJob, setLightboxJob] = useState<PublicJob | null>(null);
  const [activeMediaTab, setActiveMediaTab] = useState<Record<string, MediaTab>>({});

  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIFY_KEY) === 'true' && typeof Notification !== 'undefined' && Notification.permission === 'granted';
    } catch {
      return false;
    }
  });

  const watchedIdsRef = useRef<Set<string>>(new Set());
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  // Load watched job IDs from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(WATCHED_JOBS_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as string[];
        watchedIdsRef.current = new Set(arr);
      }
    } catch {
      // ignore
    }
  }, []);

  const persistWatched = () => {
    try {
      localStorage.setItem(WATCHED_JOBS_KEY, JSON.stringify([...watchedIdsRef.current].slice(-30)));
    } catch {
      // ignore
    }
  };

  const triggerCompletionAlert = useCallback(
    (job: PublicJob) => {
      if (notifiedIdsRef.current.has(job.id)) return;
      notifiedIdsRef.current.add(job.id);
      watchedIdsRef.current.delete(job.id);
      persistWatched();

      setInfoMsg(`Batthak just finished drawing "${job.character}"!`);
      playDoneChime();

      if (notifyEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`Batthak finished ${job.character}!`, {
            body: `Your Sketch.io drawing of ${job.character} is ready to view & download.`,
            icon: job.imageUrl || undefined,
          });
        } catch {
          // ignore notification constructor errors
        }
      }
    },
    [notifyEnabled]
  );

  const fetchQueue = useCallback(async () => {
    try {
      const res = await fetch(`/api/batthak?clientId=${encodeURIComponent(clientId)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as BatthakApiResponse;
      if (!json.success) return;

      // Track any of our currently active jobs so we alert when they finish
      if (json.current?.isMine) watchedIdsRef.current.add(json.current.id);
      json.queue.forEach((j) => {
        if (j.isMine) watchedIdsRef.current.add(j.id);
      });

      // Check if any watched job just moved into completed
      for (const doneJob of json.completed) {
        if (watchedIdsRef.current.has(doneJob.id)) {
          triggerCompletionAlert(doneJob);
        }
      }

      setData(json);
    } catch {
      // ignore transient network errors
    }
  }, [clientId, triggerCompletionAlert]);

  useEffect(() => {
    fetchQueue();
    const interval = setInterval(fetchQueue, 5000);
    return () => clearInterval(interval);
  }, [fetchQueue]);

  const handleToggleNotify = async () => {
    if (typeof Notification === 'undefined') {
      setErrorMsg('Your browser does not support desktop notifications (you will still hear a chime!).');
      return;
    }

    if (notifyEnabled) {
      setNotifyEnabled(false);
      localStorage.setItem(NOTIFY_KEY, 'false');
      setInfoMsg('Browser notifications paused.');
      return;
    }

    if (Notification.permission === 'granted') {
      setNotifyEnabled(true);
      localStorage.setItem(NOTIFY_KEY, 'true');
      setInfoMsg('Notifications enabled! Keep this tab open to be alerted when your sketch finishes.');
      return;
    }

    if (Notification.permission === 'denied') {
      setErrorMsg('Notifications are blocked in your browser site settings. Allow them for felixau.in to get popups.');
      return;
    }

    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifyEnabled(true);
      localStorage.setItem(NOTIFY_KEY, 'true');
      setInfoMsg('Notifications enabled! You will get a popup as soon as Batthak finishes your character.');
    } else {
      setErrorMsg('Notification permission was not granted.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = character.trim();
    if (!clean || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      if (requester.trim()) {
        localStorage.setItem(NAME_KEY, requester.trim());
      }
    } catch {
      // ignore
    }

    try {
      const res = await fetch('/api/batthak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          character: clean,
          requester: requester.trim() || 'Visitor',
          clientId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || 'Could not add character to queue.');
      } else {
        const job: PublicJob = json.job;
        watchedIdsRef.current.add(job.id);
        persistWatched();
        setCharacter('');
        setInfoMsg(
          data?.current
            ? `"${job.character}" is #${json.position} in queue! Batthak is finishing "${data.current.character}" first.`
            : `"${job.character}" added to queue (#${json.position})! Batthak checks every 30s.`
        );
        await fetchQueue();
      }
    } catch {
      setErrorMsg('Network error submitting your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const myActiveJob =
    data?.current?.isMine
      ? data.current
      : data?.queue.find((j) => j.isMine) || null;

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.brand}>
            <div className={styles.avatar} aria-hidden="true">
              🦆
            </div>
            <div className={styles.titleWrap}>
              <h1>
                BATTHAK <Sparkles size={16} />
              </h1>
              <p className={styles.subtitle}>
                Live Sketch.io AI Artist · Checks queue every 30s
              </p>
            </div>
          </div>

          <div className={styles.headerActions}>
            <span className={styles.statusPill}>
              <span
                className={`${styles.dot} ${
                  data?.workerOnline ? styles.dotOnline : styles.dotStandby
                }`}
              />
              {data?.workerOnline ? 'Batthak Online' : 'Batthak Standby'}
            </span>

            <button
              type="button"
              onClick={handleToggleNotify}
              className={`${styles.notifyBtn} ${notifyEnabled ? styles.notifyBtnActive : ''}`}
              title="Get a browser notification when your character drawing finishes"
            >
              {notifyEnabled ? <Bell size={14} /> : <BellOff size={14} />}
              {notifyEnabled ? 'Notifications On' : 'Notify Me'}
            </button>
          </div>
        </div>

        {/* Live Queue Status Bar */}
        <div className={styles.queueBar}>
          <div className={styles.queueRow}>
            {data?.current ? (
              <span className={styles.nowDrawingBadge}>
                <Paintbrush size={13} />
                Now Drawing: {data.current.character}
                {data.current.isMine ? ' (Yours!)' : ''}
              </span>
            ) : (
              <span className={styles.nowDrawingBadge}>
                <Paintbrush size={13} />
                Easel Idle — Ready for your character!
              </span>
            )}

            <span style={{ fontSize: '0.78rem', color: 'var(--text-light)' }}>
              {data?.queue.length
                ? `${data.queue.length} waiting in queue`
                : 'Queue is empty'}
            </span>
          </div>

          {data && data.queue.length > 0 && (
            <div className={styles.queuePills}>
              {data.queue.map((item) => (
                <span
                  key={item.id}
                  className={`${styles.queuePill} ${item.isMine ? styles.queuePillMine : ''}`}
                >
                  <Clock size={12} />
                  #{item.position} {item.character}
                  {item.isMine ? ' · You' : ''}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Chat Feed */}
        <div className={styles.feed}>
          {/* Intro Message */}
          <div className={styles.msgRow}>
            <div className={styles.msgAvatar}>🦆</div>
            <div className={styles.msgBubble}>
              <div className={styles.msgMeta}>
                <span className={styles.msgAuthor}>Batthak</span>
                <span>Studio Guide</span>
              </div>
              <p>
                Quack! I&apos;m <strong>Batthak</strong>. Type any character name below (like{' '}
                <em>Iron Man</em>, <em>Magneto</em>, or <em>Pikachu</em>) and I&apos;ll add it to my
                live <strong>Sketch.io</strong> drawing queue.
              </p>
              <p style={{ marginTop: 6, color: 'var(--text-light)', fontSize: '0.84rem' }}>
                I poll the queue every 30 seconds, sketch each character live, wait 15 seconds, save
                it, and post the finished PNG along with a <strong>1-minute timelapse video</strong>,{' '}
                <strong>30s GIF</strong>, and <strong>15s GIF</strong> right here. Hit{' '}
                <strong>Notify Me</strong> above to get a popup when yours is done!
              </p>
            </div>
          </div>

          {/* Active Drawing Bubble */}
          {data?.current && (
            <div className={styles.msgRow}>
              <div className={styles.msgAvatar}>🎨</div>
              <div className={styles.msgBubble}>
                <div className={styles.msgMeta}>
                  <span className={styles.msgAuthor}>Batthak</span>
                  <span>Currently sketching · {formatTime(data.current.startedAt)}</span>
                </div>
                <p>
                  Working on <strong>{data.current.character}</strong> right now (requested by{' '}
                  {data.current.requester})!
                </p>
                <div className={styles.drawingShimmer}>
                  <Paintbrush size={15} />
                  Painting live on Sketch.io… will drop the PNG here shortly.
                </div>
              </div>
            </div>
          )}

          {/* User's Queued Status Bubble */}
          {myActiveJob && myActiveJob.status === 'queued' && (
            <div className={`${styles.msgRow} ${styles.msgRowMine}`}>
              <div className={styles.msgAvatar}>✨</div>
              <div className={`${styles.msgBubble} ${styles.msgBubbleMine}`}>
                <div className={styles.msgMeta}>
                  <span className={styles.msgAuthor}>{myActiveJob.requester} (You)</span>
                  <span>Queued #{myActiveJob.position}</span>
                </div>
                <p>
                  <strong>{myActiveJob.character}</strong> is in the queue (#{myActiveJob.position})
                  and will be drawn as soon as possible!
                </p>
                {!notifyEnabled && (
                  <p style={{ marginTop: 6, fontSize: '0.8rem', color: 'var(--accent)' }}>
                    Tip: Click <strong>Notify Me</strong> in the top-right to get a popup when{' '}
                    {myActiveJob.character} is finished.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Completed Drawings Feed */}
          {data?.completed.map((job) => {
            const hasVideoOrGifs = Boolean(job.video60Url || job.gif30Url || job.gif15Url);
            const selectedTab: MediaTab = activeMediaTab[job.id] || 'png';
            const slug = job.character.toLowerCase().replace(/[^a-z0-9]+/g, '-');

            return (
              <div key={job.id} className={styles.msgRow}>
                <div className={styles.msgAvatar}>🦆</div>
                <div className={styles.msgBubble}>
                  <div className={styles.msgMeta}>
                    <span className={styles.msgAuthor}>Batthak</span>
                    <span>
                      Finished {formatTime(job.completedAt)} · for {job.requester}
                      {job.isMine ? ' (You!)' : ''}
                    </span>
                  </div>
                  <p>
                    Here&apos;s <strong>{job.character}</strong>!
                    {job.note ? ` — ${job.note}` : ''}
                  </p>
                  {(job.imageUrl || hasVideoOrGifs) && (
                    <div className={styles.artworkCard}>
                      {hasVideoOrGifs && (
                        <div className={styles.mediaTabs} role="tablist" aria-label="Media formats">
                          {job.imageUrl && (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={selectedTab === 'png'}
                              className={`${styles.mediaTab} ${selectedTab === 'png' ? styles.mediaTabActive : ''}`}
                              onClick={() => setActiveMediaTab((prev) => ({ ...prev, [job.id]: 'png' }))}
                            >
                              <ImageIcon size={12} /> Final PNG
                            </button>
                          )}
                          {job.video60Url && (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={selectedTab === 'video60'}
                              className={`${styles.mediaTab} ${selectedTab === 'video60' ? styles.mediaTabActive : ''}`}
                              onClick={() => setActiveMediaTab((prev) => ({ ...prev, [job.id]: 'video60' }))}
                            >
                              <Film size={12} /> 1m Timelapse
                            </button>
                          )}
                          {job.gif30Url && (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={selectedTab === 'gif30'}
                              className={`${styles.mediaTab} ${selectedTab === 'gif30' ? styles.mediaTabActive : ''}`}
                              onClick={() => setActiveMediaTab((prev) => ({ ...prev, [job.id]: 'gif30' }))}
                            >
                              30s GIF
                            </button>
                          )}
                          {job.gif15Url && (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={selectedTab === 'gif15'}
                              className={`${styles.mediaTab} ${selectedTab === 'gif15' ? styles.mediaTabActive : ''}`}
                              onClick={() => setActiveMediaTab((prev) => ({ ...prev, [job.id]: 'gif15' }))}
                            >
                              15s GIF
                            </button>
                          )}
                        </div>
                      )}

                      {selectedTab === 'png' && job.imageUrl && (
                        <img
                          src={job.imageUrl}
                          alt={`Batthak's Sketch.io drawing of ${job.character}`}
                          className={styles.artworkImg}
                          loading="lazy"
                          onClick={() => setLightboxJob(job)}
                        />
                      )}
                      {selectedTab === 'video60' && job.video60Url && (
                        <video
                          src={job.video60Url}
                          controls
                          loop
                          playsInline
                          preload="metadata"
                          poster={job.imageUrl}
                          className={styles.artworkVideo}
                        />
                      )}
                      {selectedTab === 'gif30' && job.gif30Url && (
                        <img
                          src={job.gif30Url}
                          alt={`30-second timelapse GIF of ${job.character}`}
                          className={styles.artworkImg}
                          loading="lazy"
                        />
                      )}
                      {selectedTab === 'gif15' && job.gif15Url && (
                        <img
                          src={job.gif15Url}
                          alt={`15-second timelapse GIF of ${job.character}`}
                          className={styles.artworkImg}
                          loading="lazy"
                        />
                      )}

                      <div className={styles.artworkFooter}>
                        <span>{job.character}</span>
                        <div className={styles.downloadGroup}>
                          {job.imageUrl && (
                            <a
                              href={job.imageUrl}
                              download={`batthak-${slug}.png`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.downloadBtn}
                            >
                              <Download size={12} /> PNG
                            </a>
                          )}
                          {job.video60Url && (
                            <a
                              href={job.video60Url}
                              download={`batthak-${slug}-60s.mp4`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.downloadBtnSecondary}
                            >
                              <Download size={12} /> 1m MP4
                            </a>
                          )}
                          {job.gif30Url && (
                            <a
                              href={job.gif30Url}
                              download={`batthak-${slug}-30s.gif`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.downloadBtnSecondary}
                            >
                              <Download size={12} /> 30s GIF
                            </a>
                          )}
                          {job.gif15Url && (
                            <a
                              href={job.gif15Url}
                              download={`batthak-${slug}-15s.gif`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.downloadBtnSecondary}
                            >
                              <Download size={12} /> 15s GIF
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Input Composer */}
        <form className={styles.composer} onSubmit={handleSubmit}>
          <div className={styles.suggestions}>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                className={styles.chip}
                onClick={() => setCharacter(s)}
              >
                {s}
              </button>
            ))}
          </div>

          <div className={styles.inputRow}>
            <input
              type="text"
              value={requester}
              onChange={(e) => setRequester(e.target.value)}
              placeholder="Your name (optional)"
              maxLength={24}
              className={styles.nameInput}
              aria-label="Your name"
            />
            <input
              type="text"
              value={character}
              onChange={(e) => setCharacter(e.target.value)}
              placeholder="Name a character for Batthak to draw (e.g. Iron Man)..."
              maxLength={60}
              className={styles.charInput}
              aria-label="Character name"
            />
            <button
              type="submit"
              disabled={submitting || character.trim().length < 2}
              className={styles.sendBtn}
            >
              <Send size={15} />
              {submitting ? 'Queuing...' : 'Queue'}
            </button>
          </div>

          {errorMsg && <div className={styles.feedbackError}>{errorMsg}</div>}
          {infoMsg && <div className={styles.feedbackInfo}>{infoMsg}</div>}
        </form>
      </div>

      {/* Lightbox Modal */}
      {lightboxJob && lightboxJob.imageUrl && (
        <div
          className={styles.lightbox}
          onClick={() => setLightboxJob(null)}
          role="dialog"
          aria-modal="true"
        >
          <img
            src={lightboxJob.imageUrl}
            alt={lightboxJob.character}
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            className={styles.notifyBtn}
            onClick={() => setLightboxJob(null)}
          >
            <X size={15} /> Close Preview
          </button>
        </div>
      )}
    </main>
  );
};
