import React, { useEffect, useState } from 'react';

const listeners = new Set();
let sharedTimer = null;
let currentNowMs = Date.now();

function startTickerIfNeeded() {
  if (sharedTimer || listeners.size === 0) return;
  currentNowMs = Date.now();
  sharedTimer = window.setInterval(() => {
    currentNowMs = Date.now();
    for (const cb of listeners) {
      cb(currentNowMs);
    }
  }, 1000);
}

function stopTickerIfIdle() {
  if (listeners.size === 0 && sharedTimer) {
    window.clearInterval(sharedTimer);
    sharedTimer = null;
  }
}

export function useSharedNowMs(enabled = true) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    const onTick = (ts) => setNowMs(ts);
    listeners.add(onTick);
    startTickerIfNeeded();
    return () => {
      listeners.delete(onTick);
      stopTickerIfIdle();
    };
  }, [enabled]);
  return nowMs;
}

export function formatDurationHMS(ms) {
  const safeSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatWaitDurationShort(ms) {
  const safeSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function LiveHmsTimer({ startIso, endIso = null, isTerminal = false, className = '' }) {
  const endMs = endIso ? Date.parse(endIso) : NaN;
  const shouldTick = !isTerminal && !Number.isFinite(endMs);
  const nowMs = useSharedNowMs(shouldTick);
  const startMs = Date.parse(startIso || 0);
  const effectiveNow = Number.isFinite(endMs) ? endMs : nowMs;
  const elapsedMs = Number.isFinite(startMs) ? Math.max(0, effectiveNow - startMs) : 0;
  return <div className={className}>{formatDurationHMS(elapsedMs)}</div>;
}

export function LiveShortDuration({
  startIso,
  endIso = null,
  prefix = '',
  suffix = '',
  style = undefined,
}) {
  const endMs = endIso ? Date.parse(endIso) : NaN;
  const shouldTick = Boolean(startIso) && !Number.isFinite(endMs);
  const nowMs = useSharedNowMs(shouldTick);
  const startMs = Date.parse(startIso || 0);
  if (!Number.isFinite(startMs)) return null;
  const effectiveNow = Number.isFinite(endMs) ? endMs : nowMs;
  const elapsedMs = Math.max(0, effectiveNow - startMs);
  return (
    <span style={style}>
      {prefix}
      {formatWaitDurationShort(elapsedMs)}
      {suffix}
    </span>
  );
}
