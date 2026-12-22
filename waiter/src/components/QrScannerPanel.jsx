import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  QrCode,
  RefreshCw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { useWaiter } from '../context/WaiterContext';

const DECODER_HOST_ID = 'altaf-waiter-qr-decoder-host';
const DECODE_INTERVAL_MS = 160;

function devLog(event, details = {}) {
  if (import.meta.env.DEV) {
    console.debug(`[WaiterQR] ${event}`, details);
  }
}

function nextAnimationFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

function classifyCameraError(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || err || '');
  const lower = `${name} ${msg}`.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    lower.includes('permission') ||
    lower.includes('denied') ||
    lower.includes('notallowed')
  ) {
    return (
      'Camera permission was denied or dismissed. Open your browser site settings (tap the lock/site icon near the address bar), set Camera to Allow, and tap Retry Camera.'
    );
  }
  if (
    name === 'NotReadableError' ||
    lower.includes('notreadable') ||
    lower.includes('could not start video') ||
    lower.includes('device in use')
  ) {
    return (
      'Camera is currently busy or used by another application. Close other camera apps and tap Retry Camera.'
    );
  }
  if (
    name === 'NotFoundError' ||
    lower.includes('requested device not found') ||
    lower.includes('no camera')
  ) {
    return (
      'No usable camera was found on this device. You can paste the scanned table QR URL or token manually below.'
    );
  }
  if (name === 'OverconstrainedError' || lower.includes('overconstrained')) {
    return 'Selected camera mode is unsupported on this device. Tap Switch Camera or Retry Camera.';
  }
  if (lower.includes('secure context') || lower.includes('https')) {
    return 'Camera access requires a secure HTTPS connection (or localhost).';
  }
  return msg || 'Unable to start live camera preview. Tap Retry Camera or use the manual QR input below.';
}

async function waitForVideoReadyAndPlay(videoEl, track, sessionGuard, timeoutMs = 8000) {
  if (!videoEl) {
    throw new Error('Camera video element is unavailable.');
  }

  videoEl.autoplay = true;
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.setAttribute('autoplay', '');
  videoEl.setAttribute('muted', 'true');
  videoEl.setAttribute('playsinline', 'true');
  videoEl.setAttribute('webkit-playsinline', 'true');

  const deadline = Date.now() + timeoutMs;
  let lastPlayError = null;

  while (Date.now() < deadline) {
    if (!sessionGuard()) {
      return false;
    }
    if (track && track.readyState === 'ended') {
      throw new Error('Camera track ended before preview could stabilize.');
    }

    if (videoEl.readyState >= 1 && videoEl.paused) {
      try {
        await videoEl.play();
      } catch (playErr) {
        if (playErr?.name === 'NotAllowedError') {
          throw playErr;
        }
        lastPlayError = playErr;
      }
    }

    if (
      videoEl.readyState >= 2 &&
      videoEl.videoWidth > 0 &&
      videoEl.videoHeight > 0 &&
      !videoEl.paused &&
      (!track || track.readyState === 'live')
    ) {
      devLog('video_playback_started', {
        videoWidth: videoEl.videoWidth,
        videoHeight: videoEl.videoHeight,
        readyState: videoEl.readyState,
        trackState: track?.readyState || 'none',
        enabled: track?.enabled,
        muted: track?.muted,
      });
      return true;
    }

    await new Promise((resolve) => setTimeout(resolve, 90));
  }

  throw (
    lastPlayError ||
    new Error('Camera stream opened, but live video frames did not start rendering.')
  );
}

export default function QrScannerPanel({ autoStart = false, onClose, onSuccessNavigate }) {
  const { user, scanQrToken, showToast } = useWaiter();
  const navigate = useNavigate();

  const [manualInput, setManualInput] = useState('');
  const [validating, setValidating] = useState(false);
  const [scanError, setScanError] = useState('');

  // cameraStatus: 'idle' | 'starting' | 'active' | 'error'
  const [cameraStatus, setCameraStatus] = useState('idle');
  const [cameraError, setCameraError] = useState('');
  const [cameras, setCameras] = useState([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState(0);
  const [preferredFacingMode, setPreferredFacingMode] = useState('environment');

  // Stable refs own all live camera resources so normal React state updates never restart or kill tracks
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const trackEndedHandlerRef = useRef(null);
  const decodeTimerRef = useRef(null);
  const isDecodingFrameRef = useRef(false);
  const nativeDetectorRef = useRef(null);
  const html5DecoderRef = useRef(null);

  const sessionIdRef = useRef(0);
  const initializingRef = useRef(false);
  const scanLockRef = useRef(false);
  const mountedRef = useRef(true);
  const validateValueRef = useRef(null);

  const stopDecodeLoop = useCallback(() => {
    if (decodeTimerRef.current !== null) {
      clearInterval(decodeTimerRef.current);
      decodeTimerRef.current = null;
    }
    isDecodingFrameRef.current = false;
  }, []);

  const releaseStreamResources = useCallback(
    (reason = 'manual_stop') => {
      sessionIdRef.current += 1;
      stopDecodeLoop();

      const activeTrack = trackRef.current;
      if (activeTrack && trackEndedHandlerRef.current) {
        try {
          activeTrack.removeEventListener('ended', trackEndedHandlerRef.current);
        } catch {
          // ignore listener cleanup errors
        }
      }
      trackEndedHandlerRef.current = null;
      trackRef.current = null;

      const activeStream = streamRef.current;
      if (activeStream) {
        try {
          activeStream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore individual track stop errors
            }
          });
        } catch {
          // ignore stream cleanup errors
        }
      }
      streamRef.current = null;

      const videoEl = videoRef.current;
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.srcObject = null;
          videoEl.removeAttribute('src');
        } catch {
          // ignore video DOM reset errors
        }
      }

      devLog('stream_stopped', { reason, sessionId: sessionIdRef.current });

      if (mountedRef.current) {
        setCameraStatus('idle');
      }
    },
    [stopDecodeLoop]
  );

  const handleCloseScanner = useCallback(() => {
    releaseStreamResources('close_button');
    if (onClose) {
      onClose();
    }
  }, [releaseStreamResources, onClose]);

  const validateValue = useCallback(
    async (rawValue) => {
      const cleaned = String(rawValue || '').trim();
      if (!cleaned || scanLockRef.current) return;
      scanLockRef.current = true;
      setValidating(true);
      setScanError('');

      try {
        const res = await scanQrToken(cleaned);
        releaseStreamResources('scan_success');
        showToast(`Table 0${res.tableNumber} unlocked.`, 'success');
        if (onSuccessNavigate) {
          onSuccessNavigate(res.tableNumber);
        } else {
          navigate(`/table/${res.tableNumber}`, { replace: true });
        }
      } catch (err) {
        if (mountedRef.current) {
          setScanError(err.message || 'QR code validation failed.');
        }
      } finally {
        if (mountedRef.current) {
          setValidating(false);
        }
        scanLockRef.current = false;
      }
    },
    [scanQrToken, releaseStreamResources, showToast, navigate, onSuccessNavigate]
  );

  useEffect(() => {
    validateValueRef.current = validateValue;
  }, [validateValue]);

  const ensureDecoderReady = useCallback(() => {
    if (!nativeDetectorRef.current && typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        nativeDetectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        nativeDetectorRef.current = null;
      }
    }

    if (!html5DecoderRef.current) {
      try {
        const host = document.getElementById(DECODER_HOST_ID);
        if (host) {
          const qrInstance = new Html5Qrcode(DECODER_HOST_ID, {
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            useBarCodeDetectorIfSupported: false,
            verbose: false,
          });
          if (qrInstance?.qrcode) {
            html5DecoderRef.current = qrInstance.qrcode;
          }
        }
      } catch {
        html5DecoderRef.current = null;
      }
    }
  }, []);

  const startDecodeLoop = useCallback(
    (mySessionId) => {
      stopDecodeLoop();
      ensureDecoderReady();

      if (!canvasRef.current && typeof document !== 'undefined') {
        canvasRef.current = document.createElement('canvas');
      }

      decodeTimerRef.current = setInterval(async () => {
        if (!mountedRef.current || sessionIdRef.current !== mySessionId) {
          stopDecodeLoop();
          return;
        }

        const videoEl = videoRef.current;
        const activeTrack = trackRef.current;

        if (!videoEl || !streamRef.current || !activeTrack || activeTrack.readyState !== 'live') {
          if (activeTrack && activeTrack.readyState === 'ended') {
            devLog('track_ended_detected_in_loop', { sessionId: mySessionId });
            releaseStreamResources('track_ended_loop');
            if (mountedRef.current) {
              setCameraStatus('error');
              setCameraError('Live camera feed stopped unexpectedly. Tap Retry Camera to resume.');
            }
          }
          return;
        }

        if (
          scanLockRef.current ||
          isDecodingFrameRef.current ||
          videoEl.readyState < 2 ||
          videoEl.videoWidth <= 0 ||
          videoEl.videoHeight <= 0 ||
          videoEl.paused
        ) {
          return;
        }

        isDecodingFrameRef.current = true;
        try {
          if (nativeDetectorRef.current) {
            try {
              const detected = await nativeDetectorRef.current.detect(videoEl);
              if (Array.isArray(detected) && detected.length > 0 && detected[0]?.rawValue) {
                if (mountedRef.current && sessionIdRef.current === mySessionId && validateValueRef.current) {
                  validateValueRef.current(detected[0].rawValue);
                }
                return;
              }
            } catch {
              // Fall back to ZXing canvas decode below
            }
          }

          const decoder = html5DecoderRef.current;
          const canvas = canvasRef.current;
          if (decoder && canvas) {
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(videoEl.videoWidth, videoEl.videoHeight));
            const targetW = Math.max(160, Math.round(videoEl.videoWidth * scale));
            const targetH = Math.max(160, Math.round(videoEl.videoHeight * scale));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(videoEl, 0, 0, targetW, targetH);
              const decoded = await decoder.decodeAsync(canvas);
              if (decoded?.text && mountedRef.current && sessionIdRef.current === mySessionId && validateValueRef.current) {
                validateValueRef.current(decoded.text);
              }
            }
          }
        } catch {
          // Expected when frame has no QR code yet
        } finally {
          isDecodingFrameRef.current = false;
        }
      }, DECODE_INTERVAL_MS);
    },
    [ensureDecoderReady, releaseStreamResources, stopDecodeLoop]
  );

  const startCamera = useCallback(
    async ({ deviceId = null, facingMode = preferredFacingMode } = {}) => {
      if (initializingRef.current) {
        devLog('init_skipped_already_starting');
        return;
      }
      initializingRef.current = true;

      try {
        releaseStreamResources('restart_or_init');
        const mySessionId = sessionIdRef.current;
        if (!mountedRef.current) return;

        devLog('camera_init_started', { sessionId: mySessionId, deviceId: Boolean(deviceId), facingMode });
        setCameraError('');
        setScanError('');

        const isLocalhost =
          typeof window !== 'undefined' &&
          /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || '');
        if (typeof window !== 'undefined' && !window.isSecureContext && !isLocalhost) {
          setCameraStatus('error');
          setCameraError('Camera preview requires HTTPS. Open the Waiter Portal over HTTPS.');
          return;
        }

        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          setCameraStatus('error');
          setCameraError(
            'Live camera scanning is not supported by this browser. Use manual QR input below.'
          );
          return;
        }

        setCameraStatus('starting');
        await nextAnimationFrame();

        if (!mountedRef.current || sessionIdRef.current !== mySessionId) {
          return;
        }

        const acquireStream = async (videoConstraints) => {
          return navigator.mediaDevices.getUserMedia({
            audio: false,
            video: videoConstraints,
          });
        };

        let mediaStream = null;
        const primaryConstraints = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } };

        try {
          mediaStream = await acquireStream(primaryConstraints);
        } catch (primaryErr) {
          if (!mountedRef.current || sessionIdRef.current !== mySessionId) return;

          const errText = `${primaryErr?.name || ''} ${primaryErr?.message || primaryErr || ''}`;
          const isPermissionBlocked = /notallowed|permission|denied|notreadable|could not start/i.test(
            errText
          );
          if (isPermissionBlocked) {
            throw primaryErr;
          }

          // Fallback cleanly without calling Html5Qrcode.getCameras()
          try {
            mediaStream = await acquireStream(
              !deviceId && facingMode === 'environment'
                ? { facingMode: { ideal: 'user' } }
                : true
            );
            if (mountedRef.current && !deviceId && facingMode === 'environment') {
              setPreferredFacingMode('user');
            }
          } catch {
            mediaStream = await acquireStream(true);
          }
        }

        if (!mediaStream) {
          throw new Error('Browser did not return a camera stream.');
        }

        if (!mountedRef.current || sessionIdRef.current !== mySessionId) {
          mediaStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
          return;
        }

        const videoTrack = mediaStream.getVideoTracks()[0] || null;
        if (!videoTrack || videoTrack.readyState !== 'live') {
          mediaStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
          throw new Error('Camera opened without an active live video track.');
        }

        devLog('stream_received', {
          sessionId: mySessionId,
          trackLabel: videoTrack.label || 'camera',
          readyState: videoTrack.readyState,
          enabled: videoTrack.enabled,
          muted: videoTrack.muted,
        });

        streamRef.current = mediaStream;
        trackRef.current = videoTrack;

        const onTrackEnded = () => {
          devLog('track_ended_event', { sessionId: mySessionId });
          if (sessionIdRef.current !== mySessionId) return;
          releaseStreamResources('browser_track_ended');
          if (mountedRef.current) {
            setCameraStatus('error');
            setCameraError(
              'Camera stream was interrupted or closed by the browser/device. Tap Retry Camera to resume.'
            );
          }
        };
        trackEndedHandlerRef.current = onTrackEnded;
        videoTrack.addEventListener('ended', onTrackEnded);

        const videoEl = videoRef.current;
        if (!videoEl) {
          throw new Error('Video preview container did not mount cleanly.');
        }

        videoEl.srcObject = mediaStream;
        devLog('video_srcobject_attached', { sessionId: mySessionId });

        const ok = await waitForVideoReadyAndPlay(
          videoEl,
          videoTrack,
          () => mountedRef.current && sessionIdRef.current === mySessionId,
          8000
        );

        if (!ok || !mountedRef.current || sessionIdRef.current !== mySessionId) {
          return;
        }

        setCameraStatus('active');
        startDecodeLoop(mySessionId);

        // Enumerate devices ONLY via navigator.mediaDevices.enumerateDevices() — never open a second getUserMedia stream!
        if (navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((deviceList) => {
              if (!mountedRef.current || sessionIdRef.current !== mySessionId) return;
              const videoInputs = (deviceList || [])
                .filter((d) => d.kind === 'videoinput')
                .map((d) => ({ id: d.deviceId, label: d.label || 'Camera' }));
              setCameras(videoInputs);

              const activeSettings =
                typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
              const matchedIdx = videoInputs.findIndex(
                (c) =>
                  (activeSettings.deviceId && c.id === activeSettings.deviceId) ||
                  (!activeSettings.deviceId &&
                    facingMode === 'environment' &&
                    /back|rear|environment/i.test(c.label))
              );
              if (matchedIdx >= 0) {
                setActiveCameraIndex(matchedIdx);
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        devLog('camera_init_error', { name: err?.name, message: err?.message });
        releaseStreamResources('init_error');
        if (mountedRef.current) {
          setCameraStatus('error');
          setCameraError(classifyCameraError(err));
        }
      } finally {
        initializingRef.current = false;
      }
    },
    [preferredFacingMode, releaseStreamResources, startDecodeLoop]
  );

  const handleSwitchCamera = useCallback(() => {
    const validCameras = cameras.filter((c) => c.id);
    if (validCameras.length > 1) {
      const nextIdx = (activeCameraIndex + 1) % validCameras.length;
      setActiveCameraIndex(nextIdx);
      startCamera({ deviceId: validCameras[nextIdx].id });
      return;
    }
    const nextFacing = preferredFacingMode === 'environment' ? 'user' : 'environment';
    setPreferredFacingMode(nextFacing);
    startCamera({ facingMode: nextFacing });
  }, [cameras, activeCameraIndex, preferredFacingMode, startCamera]);

  // Mount & Unmount-only lifecycle: NEVER depend on UI state or handlers that change identity
  useEffect(() => {
    mountedRef.current = true;
    devLog('component_mounted');

    if (autoStart) {
      startCamera();
    }

    return () => {
      devLog('component_unmounting');
      mountedRef.current = false;
      releaseStreamResources('unmount');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualInput.trim()) {
      setScanError('Paste or scan a valid table QR URL or token.');
      return;
    }
    validateValue(manualInput.trim());
  };

  const isVideoVisible = cameraStatus === 'starting' || cameraStatus === 'active';

  return (
    <div
      className="card"
      style={{
        padding: '1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.85rem',
      }}
    >
      <div id={DECODER_HOST_ID} aria-hidden="true" style={{ display: 'none' }} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: '0.94rem', color: 'var(--brand-navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <QrCode size={17} /> Waiter QR Scanner
        </strong>
        {onClose ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCloseScanner}
            aria-label="Close Scanner"
          >
            <X size={15} /> Close Scanner
          </button>
        ) : null}
      </div>

      <div className={`scanner-frame-box ${cameraStatus === 'active' ? 'scanner-frame-box--live' : ''}`}>
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`scanner-video-el ${isVideoVisible ? 'scanner-video-el--visible' : 'scanner-video-el--hidden'}`}
        />

        {cameraStatus === 'active' ? (
          <>
            <div className="scanner-live-badge" role="status">
              <span className="scanner-live-dot" />
              Camera Active • Scanning
            </div>
            <div className="scanner-reticle-overlay">
              <div className="scanner-reticle-box" />
            </div>
          </>
        ) : null}

        {cameraStatus === 'starting' ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(15, 23, 42, 0.72)',
              color: '#ffffff',
              padding: '1rem',
              textAlign: 'center',
              zIndex: 5,
            }}
          >
            <div>
              <Camera size={34} style={{ margin: '0 auto 0.45rem', opacity: 0.9 }} />
              <div style={{ fontSize: '0.9rem', fontWeight: 700 }}>Starting Camera...</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--brand-silver)', marginTop: 4 }}>
                Allow camera access when prompted by your browser
              </div>
            </div>
          </div>
        ) : null}

        {cameraStatus === 'idle' || cameraStatus === 'error' ? (
          <div
            style={{
              position: 'relative',
              zIndex: 3,
              color: '#C7D2E2',
              padding: '1.25rem',
              textAlign: 'center',
            }}
          >
            <QrCode size={42} style={{ margin: '0 auto 0.5rem', opacity: 0.92 }} />
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#ffffff' }}>
              {cameraStatus === 'error' ? 'Camera Preview Unavailable' : 'Table QR Camera Scanner'}
            </div>
            <div style={{ fontSize: '0.78rem', opacity: 0.85, marginTop: 4 }}>
              Point your rear camera at Table 01–06 QR (`{user?.adminId}`)
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        {cameraStatus === 'idle' ? (
          <button
            type="button"
            className="btn btn-primary btn-touch"
            style={{ flex: '1 1 200px' }}
            onClick={() => startCamera()}
          >
            <Camera size={17} /> Start Camera Scanner
          </button>
        ) : null}

        {cameraStatus === 'starting' || cameraStatus === 'active' ? (
          <>
            <button
              type="button"
              className="btn btn-secondary btn-touch"
              style={{ flex: '1 1 140px' }}
              onClick={handleCloseScanner}
            >
              <X size={16} /> Close Scanner
            </button>
            {cameraStatus === 'active' ? (
              <button
                type="button"
                className="btn btn-primary btn-touch"
                style={{ flex: '1 1 140px' }}
                onClick={handleSwitchCamera}
              >
                <SwitchCamera size={16} /> Switch Camera
              </button>
            ) : null}
          </>
        ) : null}

        {cameraStatus === 'error' ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-touch"
              style={{ flex: '1 1 150px' }}
              onClick={() => startCamera()}
            >
              <RefreshCw size={16} /> Retry Camera
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-touch"
              style={{ flex: '1 1 140px' }}
              onClick={handleSwitchCamera}
            >
              <SwitchCamera size={16} /> Switch Camera
            </button>
          </>
        ) : null}
      </div>

      {cameraError ? (
        <div
          role="alert"
          style={{
            padding: '0.75rem 0.85rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '0.82rem',
            display: 'flex',
            gap: '0.5rem',
            alignItems: 'flex-start',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{cameraError}</span>
        </div>
      ) : null}

      {scanError ? (
        <div
          role="alert"
          style={{
            padding: '0.72rem 0.85rem',
            borderRadius: 'var(--radius-sm)',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.84rem',
            display: 'flex',
            gap: '0.45rem',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{scanError}</span>
        </div>
      ) : null}

      <form onSubmit={handleManualSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <label
          htmlFor="manual-qr-input"
          style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}
        >
          Manual QR Link / Opaque Token Fallback
        </label>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <input
            id="manual-qr-input"
            type="text"
            className="input-field"
            style={{ flex: '1 1 180px' }}
            placeholder="Paste QR URL or token..."
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-touch" disabled={validating}>
            {validating ? 'Checking...' : 'Unlock Table'}
          </button>
        </div>
      </form>
    </div>
  );
}
