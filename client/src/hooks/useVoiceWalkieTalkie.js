import { useCallback, useEffect, useRef, useState } from 'react';

const CONNECTION_WATCHDOG_MS = 22 * 1000;
const DISCONNECT_GRACE_MS = 6 * 1000;

/**
 * Push-to-Talk (Walkie-Talkie) WebRTC P2P Voice hook.
 *
 * Security & privacy guarantees:
 * - Fresh consent required in every chat (always starts 'off').
 * - Server is the single floor referee (strictly 1 speaker at a time, max 60s per turn).
 * - Microphone audio track is enabled ONLY while this user holds the server floor.
 * - Remote audio plays ONLY while partner holds the server floor AND incoming audio is not muted.
 * - Zero audio recording or storage.
 * - Handles mic denied, no mic, background/blur, iOS Safari audio unlock, and strict NAT fallback.
 */
export function useVoiceWalkieTalkie({
  socket,
  emitWithAck,
  phase,
  chatId,
  socketConnected,
  voiceEnabled,
}) {
  // 'off' | 'requesting' | 'incoming' | 'connecting' | 'active'
  const [voiceState, setVoiceState] = useState('off');
  // 'none' | 'me' | 'partner'
  const [floorHolder, setFloorHolder] = useState('none');
  const [remainingSeconds, setRemainingSeconds] = useState(60);
  const [incomingMuted, setIncomingMuted] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  // 'unknown' | 'ready' | 'denied' | 'missing' | 'unsupported'
  const [micStatus, setMicStatus] = useState('unknown');
  const [micPrompting, setMicPrompting] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');

  const remoteAudioRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const micPromiseRef = useRef(null);
  const audioSenderRef = useRef(null);
  const pcReadyRef = useRef(false);
  const pendingSignalsRef = useRef([]);
  const pendingIceRef = useRef([]);
  const watchdogRef = useRef(null);
  const disconnectGraceRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const floorExpiresAtRef = useRef(0);
  const voiceStateRef = useRef('off');
  const floorHolderRef = useRef('none');
  const incomingMutedRef = useRef(false);
  const holdingButtonRef = useRef(false);

  voiceStateRef.current = voiceState;
  floorHolderRef.current = floorHolder;
  incomingMutedRef.current = incomingMuted;

  const showNotice = useCallback((msg, durationMs = 5000) => {
    setVoiceNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    if (msg && durationMs > 0) {
      noticeTimerRef.current = setTimeout(() => {
        setVoiceNotice('');
        noticeTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  // Strictly sync local mic track & remote speaker state with server floor + mute flag
  const syncAudioGating = useCallback(() => {
    const canTransmit = voiceStateRef.current === 'active' && floorHolderRef.current === 'me';
    const localStream = localStreamRef.current;
    if (localStream) {
      for (const track of localStream.getAudioTracks()) {
        track.enabled = canTransmit;
      }
    }

    const canListen =
      voiceStateRef.current === 'active' &&
      floorHolderRef.current === 'partner' &&
      !incomingMutedRef.current;

    const remoteStream = remoteStreamRef.current;
    if (remoteStream) {
      for (const track of remoteStream.getAudioTracks()) {
        track.enabled = canListen;
      }
    }

    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      audioEl.muted = !canListen;
      if (canListen && audioEl.srcObject && audioEl.paused) {
        const playPromise = audioEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            if (err?.name === 'NotAllowedError') {
              setNeedsAudioUnlock(true);
            }
          });
        }
      }
    }
  }, []);

  useEffect(() => {
    syncAudioGating();
  }, [voiceState, floorHolder, incomingMuted, syncAudioGating]);

  // Unlock iPhone Safari / mobile HTMLAudioElement inside a direct user gesture
  const unlockAudio = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    try {
      const prevMuted = audioEl.muted;
      if (!audioEl.srcObject) {
        audioEl.muted = true;
      }
      const p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          setNeedsAudioUnlock(false);
          if (!audioEl.srcObject) {
            audioEl.pause();
          }
          audioEl.muted = prevMuted;
          syncAudioGating();
        }).catch(() => {
          // Will prompt user tap when remote audio actually arrives if still blocked
        });
      }
    } catch {
      // Ignore unlock errors on unsupported browsers
    }
  }, [syncAudioGating]);

  const clearTimers = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (disconnectGraceRef.current) {
      clearTimeout(disconnectGraceRef.current);
      disconnectGraceRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const teardownPeer = useCallback(({ keepLocalStream = false } = {}) => {
    clearTimers();
    holdingButtonRef.current = false;
    pcReadyRef.current = false;
    pendingSignalsRef.current = [];
    pendingIceRef.current = [];
    floorExpiresAtRef.current = 0;

    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }
    audioSenderRef.current = null;

    if (!keepLocalStream && localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.enabled = false;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      localStreamRef.current = null;
      setMicStatus('unknown');
    }

    remoteStreamRef.current = null;
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
        remoteAudioRef.current.muted = true;
      } catch {
        // Ignore audio reset errors
      }
    }

    setFloorHolder('none');
    setRemainingSeconds(60);
    setNeedsAudioUnlock(false);
  }, [clearTimers]);

  // Acquire microphone cleanly inside a direct user tap gesture (tracks stay disabled until server grants floor)
  // Deduplicates concurrent calls and falls back to simple { audio: true } on constrained mobile hardware.
  const acquireMicrophone = useCallback(async () => {
    if (localStreamRef.current) {
      const hasLiveTrack = localStreamRef.current
        .getAudioTracks()
        .some((t) => t.readyState === 'live');
      if (hasLiveTrack) {
        for (const t of localStreamRef.current.getAudioTracks()) {
          t.enabled = false;
        }
        setMicStatus('ready');
        return localStreamRef.current;
      }
      localStreamRef.current = null;
    }

    // Never fire overlapping getUserMedia() prompts on rapid double-tap or signaling race
    if (micPromiseRef.current) {
      return micPromiseRef.current;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setMicStatus('unsupported');
      showNotice('Voice microphone requires HTTPS — listen-only mode.', 5000);
      return null;
    }

    setMicPrompting(true);
    const requestPromise = (async () => {
      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        } catch (firstErr) {
          const name = firstErr?.name || '';
          // On mobile/Bluetooth headsets, constraint objects can fail with OverconstrainedError/NotReadableError/AbortError
          if (
            name !== 'NotAllowedError' &&
            name !== 'PermissionDeniedError' &&
            name !== 'NotFoundError' &&
            name !== 'DevicesNotFoundError'
          ) {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          } else {
            throw firstErr;
          }
        }

        for (const track of stream.getAudioTracks()) {
          track.enabled = false; // NEVER transmit audio until server grants floor
        }
        localStreamRef.current = stream;
        setMicStatus('ready');
        return stream;
      } catch (err) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setMicStatus('denied');
          showNotice(
            'Microphone blocked. Tap "Allow Mic" or enable Microphone in browser site settings.',
            6000
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setMicStatus('missing');
          showNotice('No microphone detected — listen-only mode.', 5000);
        } else {
          setMicStatus('unsupported');
          showNotice('Could not open microphone — tap "Allow Mic" to retry.', 5000);
        }
        return null;
      } finally {
        micPromiseRef.current = null;
        setMicPrompting(false);
      }
    })();

    micPromiseRef.current = requestPromise;
    return requestPromise;
  }, [showNotice]);

  // Allow user to retry/enable microphone mid-call without disconnecting voice!
  const enableMicInActiveVoice = useCallback(async () => {
    const stream = await acquireMicrophone();
    if (!stream) return false;
    const track = stream.getAudioTracks()[0];
    if (!track) return false;
    track.enabled = false;

    const pc = pcRef.current;
    if (pc && audioSenderRef.current) {
      try {
        await audioSenderRef.current.replaceTrack(track);
        setVoiceNotice('');
        showNotice('Microphone ready! Hold to talk.', 3000);
        return true;
      } catch {
        // Fallback below
      }
    }
    if (pc) {
      try {
        const existingSender = pc.getSenders().find((s) => !s.track || s.track.kind === 'audio');
        if (existingSender) {
          await existingSender.replaceTrack(track);
          audioSenderRef.current = existingSender;
          setVoiceNotice('');
          showNotice('Microphone ready! Hold to talk.', 3000);
          return true;
        }
      } catch {
        // Ignore
      }
    }
    return true;
  }, [acquireMicrophone, showNotice]);

  const stopVoice = useCallback(
    async (reason = 'stopped') => {
      const wasActive = voiceStateRef.current !== 'off';
      teardownPeer();
      setVoiceState('off');
      if (wasActive && socketConnected) {
        await emitWithAck('voice:stop', { reason });
      }
    },
    [teardownPeer, socketConnected, emitWithAck]
  );

  // Immediately silence mic & release server floor
  const releaseFloor = useCallback(
    (reason = 'released') => {
      holdingButtonRef.current = false;
      const localStream = localStreamRef.current;
      if (localStream) {
        for (const track of localStream.getAudioTracks()) {
          track.enabled = false;
        }
      }
      if (floorHolderRef.current === 'me') {
        void emitWithAck('voice:floor_release', { reason });
      }
    },
    [emitWithAck]
  );

  const startTalking = useCallback(async () => {
    unlockAudio();
    if (voiceStateRef.current !== 'active') return;
    if (floorHolderRef.current === 'partner') {
      showNotice('Busy — your partner is talking right now.', 2500);
      return;
    }
    if (micStatus === 'denied') {
      showNotice('Microphone permission was denied. Enable mic in browser settings to talk.', 4000);
      return;
    }
    if (micStatus === 'missing') {
      showNotice('No microphone detected on this device (listen-only).', 4000);
      return;
    }
    if (micStatus === 'unsupported' || !localStreamRef.current) {
      showNotice('Microphone is unavailable on this browser.', 4000);
      return;
    }

    holdingButtonRef.current = true;
    const res = await emitWithAck('voice:floor_request', {});
    if (!res?.ok) {
      holdingButtonRef.current = false;
      if (res?.busy) {
        showNotice('Busy — your partner is talking right now.', 2500);
      } else if (res?.error) {
        showNotice(res.error, 3500);
      }
      return;
    }

    // If user already released the button while waiting for server ack, immediately release floor!
    if (!holdingButtonRef.current) {
      void emitWithAck('voice:floor_release', { reason: 'released' });
      return;
    }

    // Floor granted! Enable mic track immediately
    floorHolderRef.current = 'me';
    setFloorHolder('me');
    syncAudioGating();
  }, [unlockAudio, micStatus, emitWithAck, showNotice, syncAudioGating]);

  const requestVoice = useCallback(async () => {
    if (micPromiseRef.current) return;
    if (!voiceEnabled) {
      showNotice('Voice chat is currently disabled by the admin.', 4000);
      return;
    }
    if (typeof window === 'undefined' || !window.RTCPeerConnection) {
      showNotice('Voice chat is not supported in this browser.', 4000);
      return;
    }
    if (!window.isSecureContext) {
      showNotice('Voice requires a secure HTTPS connection.', 4000);
      return;
    }
    setVoiceNotice('');
    // Trigger getUserMedia FIRST synchronously inside the user tap gesture so mobile browsers always show the permission prompt
    const micPromise = acquireMicrophone();
    unlockAudio();
    await micPromise;
    const res = await emitWithAck('voice:request', {});
    if (!res?.ok) {
      teardownPeer();
      showNotice(res?.error || 'Could not send voice request.', 4000);
      return;
    }
    setVoiceState('requesting');
  }, [unlockAudio, voiceEnabled, acquireMicrophone, emitWithAck, teardownPeer, showNotice]);

  const respondVoice = useCallback(
    async (accept) => {
      if (accept) {
        if (micPromiseRef.current) return;
        if (typeof window === 'undefined' || !window.RTCPeerConnection) {
          showNotice('Voice chat is not supported in this browser.', 4000);
          await emitWithAck('voice:respond', { accept: false });
          setVoiceState('off');
          return;
        }
        if (!window.isSecureContext) {
          showNotice('Voice requires a secure HTTPS connection.', 4000);
          await emitWithAck('voice:respond', { accept: false });
          setVoiceState('off');
          return;
        }
        // Trigger getUserMedia FIRST synchronously inside the Accept tap gesture
        const micPromise = acquireMicrophone();
        unlockAudio();
        await micPromise;
      }
      const res = await emitWithAck('voice:respond', { accept: Boolean(accept) });
      if (!res?.ok) {
        teardownPeer();
        showNotice(res?.error || 'Could not respond to voice request.', 4000);
        setVoiceState('off');
        return;
      }
      if (!accept) {
        teardownPeer();
        setVoiceState('off');
      }
    },
    [unlockAudio, acquireMicrophone, emitWithAck, teardownPeer, showNotice]
  );

  // Process a single WebRTC offer/answer/ice signaling message safely against the active PeerConnection
  const processVoiceSignal = useCallback(
    async ({ type, data }) => {
      const pc = pcRef.current;
      if (!pc || !data) return;
      try {
        if (type === 'offer') {
          await pc.setRemoteDescription(new window.RTCSessionDescription(data));
          for (const cand of pendingIceRef.current) {
            await pc.addIceCandidate(new window.RTCIceCandidate(cand)).catch(() => {});
          }
          pendingIceRef.current = [];
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await emitWithAck('voice:signal', {
            type: 'answer',
            data: { type: answer.type, sdp: answer.sdp },
          });
        } else if (type === 'answer') {
          await pc.setRemoteDescription(new window.RTCSessionDescription(data));
          for (const cand of pendingIceRef.current) {
            await pc.addIceCandidate(new window.RTCIceCandidate(cand)).catch(() => {});
          }
          pendingIceRef.current = [];
        } else if (type === 'ice') {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(new window.RTCIceCandidate(data)).catch(() => {});
          } else {
            pendingIceRef.current.push(data);
          }
        }
      } catch {
        // Ignore stale signaling packets during teardown
      }
    },
    [emitWithAck]
  );

  // Set up WebRTC PeerConnection once both users consent (server emits voice:started)
  const initializePeerConnection = useCallback(
    async ({ role, iceServers }) => {
      teardownPeer({ keepLocalStream: true });
      setVoiceState('connecting');

      if (typeof window === 'undefined' || !window.RTCPeerConnection) {
        showNotice('Voice unavailable in this browser. Text chat still works.', 5000);
        void stopVoice('unsupported');
        return;
      }

      const pc = new window.RTCPeerConnection({
        iceServers: Array.isArray(iceServers) && iceServers.length > 0 ? iceServers : [],
        iceCandidatePoolSize: 2,
      });
      pcRef.current = pc;

      // Reuse already-acquired local mic stream (or wait for in-flight tap prompt)
      const stream =
        localStreamRef.current || (micPromiseRef.current ? await micPromiseRef.current : null);

      // If voice was stopped while waiting for getUserMedia permission prompt, abort cleanly
      if (pcRef.current !== pc) {
        if (stream) {
          for (const t of stream.getTracks()) t.stop();
        }
        localStreamRef.current = null;
        return;
      }

      if (stream && stream.getAudioTracks().length > 0) {
        for (const track of stream.getAudioTracks()) {
          track.enabled = false; // NEVER transmit audio until server grants floor
          audioSenderRef.current = pc.addTrack(track, stream);
        }
      } else {
        // Use sendrecv transceiver so tapping "Allow Mic" mid-call can attach a track immediately via replaceTrack()
        try {
          const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
          audioSenderRef.current = transceiver.sender;
        } catch {
          // Older Safari fallback handled via offerToReceiveAudio
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void emitWithAck('voice:signal', {
            type: 'ice',
            data: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const incoming = event.streams?.[0] || new MediaStream([event.track]);
        remoteStreamRef.current = incoming;
        for (const track of incoming.getAudioTracks()) {
          track.enabled =
            voiceStateRef.current === 'active' &&
            floorHolderRef.current === 'partner' &&
            !incomingMutedRef.current;
        }
        const audioEl = remoteAudioRef.current;
        if (audioEl) {
          audioEl.srcObject = incoming;
          audioEl.muted = true;
          syncAudioGating();
        }
      };

      const failNetwork = () => {
        if (pcRef.current !== pc) return;
        teardownPeer();
        setVoiceState('off');
        showNotice('Voice unavailable on this network. Text chat is still working.', 6500);
        void emitWithAck('voice:stop', { reason: 'network_failed' });
      };

      const handleConnected = () => {
        if (pcRef.current !== pc) return;
        if (watchdogRef.current) {
          clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        if (disconnectGraceRef.current) {
          clearTimeout(disconnectGraceRef.current);
          disconnectGraceRef.current = null;
        }
        setVoiceState('active');
        syncAudioGating();
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          handleConnected();
        } else if (state === 'failed') {
          failNetwork();
        } else if (state === 'disconnected') {
          if (disconnectGraceRef.current) clearTimeout(disconnectGraceRef.current);
          disconnectGraceRef.current = setTimeout(() => {
            if (pcRef.current === pc && pc.iceConnectionState === 'disconnected') {
              failNetwork();
            }
          }, DISCONNECT_GRACE_MS);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          handleConnected();
        } else if (pc.connectionState === 'failed') {
          failNetwork();
        }
      };

      // 22s watchdog in case strict firewall silently drops ICE / TURN
      watchdogRef.current = setTimeout(() => {
        if (pcRef.current === pc && voiceStateRef.current !== 'active') {
          failNetwork();
        }
      }, CONNECTION_WATCHDOG_MS);

      // Mark peer ready and flush any early signals that arrived while tracks were attaching
      pcReadyRef.current = true;
      if (pendingSignalsRef.current.length > 0) {
        const queued = pendingSignalsRef.current.splice(0);
        for (const sig of queued) {
          if (pcRef.current !== pc) break;
          await processVoiceSignal(sig);
        }
      }

      // Offerer creates SDP offer
      if (role === 'offerer') {
        try {
          const offer = await pc.createOffer({ offerToReceiveAudio: true });
          await pc.setLocalDescription(offer);
          await emitWithAck('voice:signal', {
            type: 'offer',
            data: { type: offer.type, sdp: offer.sdp },
          });
        } catch {
          failNetwork();
        }
      }
    },
    [
      teardownPeer,
      acquireMicrophone,
      emitWithAck,
      showNotice,
      stopVoice,
      syncAudioGating,
      processVoiceSignal,
    ]
  );

  // Listen to server voice events
  useEffect(() => {
    if (!socket) return undefined;

    const onRequested = () => {
      setVoiceNotice('');
      setVoiceState('incoming');
    };

    const onRequestSent = () => {
      setVoiceState('requesting');
    };

    const onDeclined = () => {
      teardownPeer();
      setVoiceState('off');
      showNotice('Voice request was declined.', 3500);
    };

    const onStarted = (payload) => {
      void initializePeerConnection(payload || {});
    };

    const onFloorChanged = ({ holder, expiresAt, maxTurnSeconds, reason }) => {
      const nextHolder = holder === 'me' || holder === 'partner' ? holder : 'none';
      floorHolderRef.current = nextHolder;
      setFloorHolder(nextHolder);

      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }

      if (nextHolder !== 'none' && expiresAt) {
        const expMs = new Date(expiresAt).getTime();
        floorExpiresAtRef.current = expMs;
        const updateCountdown = () => {
          const left = Math.max(0, Math.ceil((floorExpiresAtRef.current - Date.now()) / 1000));
          setRemainingSeconds(left);
        };
        updateCountdown();
        countdownTimerRef.current = setInterval(updateCountdown, 500);
      } else {
        floorExpiresAtRef.current = 0;
        setRemainingSeconds(maxTurnSeconds || 60);
        if (reason === 'time_limit') {
          showNotice('60-second turn limit reached — floor released.', 3500);
        }
      }

      syncAudioGating();
    };

    const onSignal = async (signalPayload) => {
      if (!signalPayload || !signalPayload.data) return;
      if (!pcRef.current || !pcReadyRef.current) {
        // Buffer early offer/ICE if remote side sent faster than local peer finished attaching tracks
        if (pendingSignalsRef.current.length < 60) {
          pendingSignalsRef.current.push(signalPayload);
        }
        return;
      }
      await processVoiceSignal(signalPayload);
    };

    const onStopped = ({ reason } = {}) => {
      teardownPeer();
      setVoiceState('off');
      if (reason === 'admin_disabled') {
        showNotice('Voice chat was disabled by the admin.', 5000);
      } else if (reason === 'network_failed') {
        showNotice('Voice unavailable on this network. Text chat is still working.', 6500);
      } else if (reason === 'partner_disconnected') {
        showNotice('Voice paused because connection dropped. You can request voice again.', 4500);
      } else if (reason === 'reported' || reason === 'blocked') {
        setVoiceNotice('');
      } else if (reason === 'stopped') {
        showNotice('Voice turned off.', 3000);
      }
    };

    socket.on('voice:requested', onRequested);
    socket.on('voice:request_sent', onRequestSent);
    socket.on('voice:declined', onDeclined);
    socket.on('voice:started', onStarted);
    socket.on('voice:floor_changed', onFloorChanged);
    socket.on('voice:signal', onSignal);
    socket.on('voice:stopped', onStopped);

    return () => {
      socket.off('voice:requested', onRequested);
      socket.off('voice:request_sent', onRequestSent);
      socket.off('voice:declined', onDeclined);
      socket.off('voice:started', onStarted);
      socket.off('voice:floor_changed', onFloorChanged);
      socket.off('voice:signal', onSignal);
      socket.off('voice:stopped', onStopped);
    };
  }, [
    socket,
    teardownPeer,
    initializePeerConnection,
    processVoiceSignal,
    showNotice,
    syncAudioGating,
  ]);

  // Reset voice completely whenever chat ends or switches to a new chat (fresh consent required!)
  useEffect(() => {
    if (phase !== 'chatting') {
      teardownPeer();
      setVoiceState('off');
      setVoiceNotice('');
    } else {
      teardownPeer();
      setVoiceState('off');
      setVoiceNotice('');
      setIncomingMuted(false);
    }
  }, [phase, chatId, teardownPeer]);

  // If socket disconnects while voice is on, release mic immediately
  useEffect(() => {
    if (!socketConnected && voiceStateRef.current !== 'off') {
      teardownPeer();
      setVoiceState('off');
    }
  }, [socketConnected, teardownPeer]);

  // Release floor immediately if app goes into background or loses focus
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') {
        releaseFloor('background');
      }
    };
    const handleBlur = () => {
      releaseFloor('blur');
    };
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [releaseFloor]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      teardownPeer();
    };
  }, [teardownPeer]);

  return {
    voiceState,
    floorHolder,
    remainingSeconds,
    incomingMuted,
    setIncomingMuted,
    needsAudioUnlock,
    micStatus,
    micPrompting,
    voiceNotice,
    setVoiceNotice,
    remoteAudioRef,
    requestVoice,
    respondVoice,
    enableMicInActiveVoice,
    startTalking,
    releaseFloor,
    stopVoice,
    unlockAudio,
  };
}
