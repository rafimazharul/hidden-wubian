import {
  Mic,
  MicOff,
  Radio,
  Volume2,
  VolumeX,
  PhoneOff,
  Check,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';

function formatCountdown(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Compact Push-to-Talk (Walkie-Talkie) glass panel rendered during active chats
 * whenever a voice request, active voice session, or voice status notice is present.
 */
export function VoiceWalkieTalkieBar({ voice, partnerName }) {
  const {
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
    respondVoice,
    enableMicInActiveVoice,
    startTalking,
    releaseFloor,
    stopVoice,
    unlockAudio,
  } = voice;

  const isTalkingMe = floorHolder === 'me';
  const isTalkingPartner = floorHolder === 'partner';
  const micUnavailable = micStatus === 'denied' || micStatus === 'missing' || micStatus === 'unsupported';
  const talkDisabled = isTalkingPartner || micUnavailable;

  function handlePointerDown(e) {
    if (talkDisabled) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    void startTalking();
  }

  function handlePointerUp(e) {
    if (e) {
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore
      }
    }
    releaseFloor('released');
  }

  function handleKeyDown(e) {
    if (talkDisabled || e.repeat) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      void startTalking();
    }
  }

  function handleKeyUp(e) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      releaseFloor('released');
    }
  }

  const statusText = isTalkingMe
    ? `You are talking · ${formatCountdown(remainingSeconds)}`
    : isTalkingPartner
      ? `${partnerName} is talking · ${formatCountdown(remainingSeconds)}`
      : incomingMuted
        ? 'Idle · Incoming muted'
        : 'Idle · Hold to talk (max 60s)';

  return (
    <>
      {/* Always keep hidden audio element mounted for iOS Safari gesture unlock */}
      <audio ref={remoteAudioRef} playsInline autoPlay className="hidden" />

      {voiceState === 'incoming' && (
        <div className="hw-glass flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Radio size={15} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            <div>
              <span className="font-bold">{partnerName} wants to use Push-to-Talk voice</span>
              <span className="ml-1.5 hw-text-muted">(1 speaker at a time · never recorded)</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={micPrompting}
              onClick={() => void respondVoice(true)}
              className="hw-btn-primary inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-55"
            >
              {micPrompting ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={13} aria-hidden="true" />
              )}
              {micPrompting ? 'Allow mic...' : 'Accept'}
            </button>
            <button
              type="button"
              onClick={() => void respondVoice(false)}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold"
              style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
            >
              <X size={13} aria-hidden="true" />
              Decline
            </button>
          </div>
        </div>
      )}

      {voiceState === 'requesting' && (
        <div className="hw-glass flex shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs">
          <span className="inline-flex items-center gap-2 hw-text-muted">
            <Loader2 size={14} className="animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            Waiting for {partnerName} to accept Push-to-Talk voice...
          </span>
          <button
            type="button"
            onClick={() => void stopVoice('cancelled')}
            className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            Cancel
          </button>
        </div>
      )}

      {voiceState === 'connecting' && (
        <div className="hw-glass flex shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs">
          <span className="inline-flex items-center gap-2 hw-text-muted">
            <Loader2 size={14} className="animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
            Connecting peer-to-peer walkie-talkie...
          </span>
          <button
            type="button"
            onClick={() => void stopVoice('stopped')}
            className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            Stop
          </button>
        </div>
      )}

      {voiceState === 'active' && (
        <div className="hw-glass flex shrink-0 flex-col gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Live speaking indicator & status */}
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${
                  isTalkingMe || isTalkingPartner ? 'animate-pulse' : ''
                }`}
                style={{
                  backgroundColor: isTalkingMe
                    ? 'var(--hw-accent)'
                    : isTalkingPartner
                      ? 'var(--hw-warm)'
                      : 'var(--hw-border)',
                }}
              />
              <span
                className="font-semibold"
                style={{
                  color: isTalkingMe
                    ? 'var(--hw-accent)'
                    : isTalkingPartner
                      ? 'var(--hw-warm)'
                      : 'var(--hw-text)',
                }}
              >
                {statusText}
              </span>
            </div>

            {/* Hold-to-Talk + Mute + Turn Off controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              {needsAudioUnlock && (
                <button
                  type="button"
                  onClick={unlockAudio}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-bold"
                  style={{ backgroundColor: 'var(--hw-warm)', color: '#ffffff' }}
                >
                  <Volume2 size={13} aria-hidden="true" />
                  Tap to enable audio
                </button>
              )}

              {micUnavailable ? (
                <button
                  type="button"
                  disabled={micPrompting}
                  onClick={() => void enableMicInActiveVoice()}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold disabled:opacity-55"
                  style={{ backgroundColor: 'var(--hw-warm)', color: '#ffffff' }}
                >
                  {micPrompting ? (
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <MicOff size={14} aria-hidden="true" />
                  )}
                  <span>{micPrompting ? 'Allow mic...' : 'Allow Mic'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={talkDisabled}
                  onPointerDown={handlePointerDown}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={handleKeyDown}
                  onKeyUp={handleKeyUp}
                  aria-pressed={isTalkingMe}
                  aria-label={
                    isTalkingPartner
                      ? `${partnerName} is talking`
                      : isTalkingMe
                        ? 'Release to stop talking'
                        : 'Hold to talk'
                  }
                  className={`inline-flex min-h-10 touch-none select-none items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-transform active:scale-95 ${
                    talkDisabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                  } ${isTalkingMe ? '' : 'hw-btn-primary'}`}
                  style={
                    isTalkingMe
                      ? {
                          backgroundColor: 'var(--hw-danger)',
                          color: '#ffffff',
                        }
                      : isTalkingPartner
                        ? {
                            backgroundColor: 'var(--hw-surface-muted)',
                            color: 'var(--hw-text-muted)',
                          }
                        : undefined
                  }
                >
                  <Mic size={14} aria-hidden="true" />
                  <span>
                    {isTalkingPartner
                      ? `${partnerName} is talking`
                      : isTalkingMe
                        ? `Talking (${formatCountdown(remainingSeconds)})`
                        : 'Hold to Talk'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  setIncomingMuted((m) => !m);
                }}
                aria-pressed={incomingMuted}
                aria-label={incomingMuted ? 'Unmute incoming voice' : 'Mute incoming voice'}
                title={incomingMuted ? 'Unmute incoming voice' : 'Mute incoming voice'}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  borderColor: incomingMuted ? 'var(--hw-warm)' : 'var(--hw-border)',
                  color: incomingMuted ? 'var(--hw-warm)' : 'var(--hw-text)',
                }}
              >
                {incomingMuted ? (
                  <VolumeX size={14} aria-hidden="true" />
                ) : (
                  <Volume2 size={14} aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{incomingMuted ? 'Muted' : 'Mute'}</span>
              </button>

              <button
                type="button"
                onClick={() => void stopVoice('stopped')}
                aria-label="Turn off voice"
                title="Turn off voice"
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-danger)' }}
              >
                <PhoneOff size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Off</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {voiceNotice && (
        <div
          role="status"
          className="hw-glass flex shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-1.5 text-xs"
          style={{ color: 'var(--hw-warm)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{voiceNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setVoiceNotice('')}
            aria-label="Dismiss voice notice"
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
