import { useEffect, useRef, useState } from 'react';
import { CheckCheck, Pencil, Reply, Smile } from 'lucide-react';
import { GlossyEmoji, renderRichEmojiText } from './GlossyEmoji.jsx';

export const REACTION_EMOJIS = ['💚', '😂', '😮', '😢', '😡', '👍'];

const SWIPE_LOCK_PX = 8;
const SWIPE_MAX_PX = 56;
const SWIPE_TRIGGER_PX = 40;
const TAP_MAX_MOVE_PX = 10;

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Single message bubble row with:
 * - Horizontal swipe-to-reply (never triggered by vertical scrolling)
 * - Simple single tap on message bubble to open reaction picker (❤️ 😂 😮 😢 😡 👍)
 * - Desktop hover / keyboard-focus Reply & React buttons
 * - Clickable quoted reply preview that scrolls to the original message
 * - NO backdrop-filter on individual message bubbles (60fps mobile performance)
 */
export function ChatMessageRow({
  msg,
  partnerName,
  disabled,
  isHighlighted,
  isSeen,
  showMeta = true,
  isGroupedWithPrev = false,
  pickerOpen,
  onOpenPicker,
  onClosePicker,
  onReply,
  onEdit,
  onReact,
  onScrollToMessage,
}) {
  const isMe = msg.sender === 'me';
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [placePickerBelow, setPlacePickerBelow] = useState(false);
  const rowRef = useRef(null);

  const gestureRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    movedBeyondTap: false,
    axis: null, // 'horizontal' | 'vertical' | null
    offset: 0,
    handledTouchTapAt: 0,
  });

  useEffect(() => {
    const g = gestureRef.current;
    return () => {
      g.active = false;
    };
  }, []);

  function togglePicker() {
    if (disabled) return;
    if (pickerOpen) {
      onClosePicker();
    } else {
      // If the message is near the top of the screen (e.g. first message or scrolled to top),
      // show the reaction/edit bar BELOW the bubble so it never gets clipped behind the header.
      const rect = rowRef.current?.getBoundingClientRect();
      setPlacePickerBelow(Boolean(rect && rect.top < 170));
      onOpenPicker(msg.id);
    }
  }

  function handleTouchStart(e) {
    if (disabled || e.touches.length !== 1) return;
    // Do not hijack taps on the quoted reply button inside the bubble
    if (e.target.closest('button')) return;

    const t = e.touches[0];
    const g = gestureRef.current;
    g.active = true;
    g.startX = t.clientX;
    g.startY = t.clientY;
    g.movedBeyondTap = false;
    g.axis = null;
    g.offset = 0;
  }

  function handleTouchMove(e) {
    const g = gestureRef.current;
    if (!g.active || e.touches.length !== 1) return;

    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX > TAP_MAX_MOVE_PX || absY > TAP_MAX_MOVE_PX) {
      g.movedBeyondTap = true;
    }

    if (g.axis === null) {
      if (absX < SWIPE_LOCK_PX && absY < SWIPE_LOCK_PX) return;
      // Vertical scroll wins whenever vertical movement is comparable to horizontal
      if (absY >= absX * 0.85) {
        g.axis = 'vertical';
        return;
      }
      g.axis = 'horizontal';
      setIsSwiping(true);
    }

    if (g.axis === 'horizontal') {
      let clamped = 0;
      if (isMe) {
        clamped = dx < 0 ? Math.max(-SWIPE_MAX_PX, dx) : Math.min(SWIPE_MAX_PX, dx);
      } else {
        clamped = dx > 0 ? Math.min(SWIPE_MAX_PX, dx) : Math.max(-SWIPE_MAX_PX, dx);
      }
      g.offset = clamped;
      setSwipeOffset(clamped);
    }
  }

  function handleTouchEnd() {
    const g = gestureRef.current;
    if (!g.active) return;

    const wasCleanTap = !g.movedBeyondTap && g.axis === null;
    const triggeredSwipe = g.axis === 'horizontal' && Math.abs(g.offset) >= SWIPE_TRIGGER_PX;

    g.active = false;
    g.axis = null;
    g.offset = 0;
    setIsSwiping(false);
    setSwipeOffset(0);

    if (triggeredSwipe && !disabled) {
      onReply(msg);
    } else if (wasCleanTap && !disabled) {
      g.handledTouchTapAt = Date.now();
      togglePicker();
    }
  }

  function handleBubbleClick(e) {
    if (disabled) return;
    if (e.target.closest('button')) return;
    // Avoid double-toggling right after a touch tap on mobile browsers
    if (Date.now() - gestureRef.current.handledTouchTapAt < 450) return;
    // Avoid opening picker if the user is selecting/copying text on desktop
    if (window.getSelection && window.getSelection().toString().length > 0) return;
    togglePicker();
  }

  const swipeProgress = Math.min(1, Math.abs(swipeOffset) / SWIPE_TRIGGER_PX);
  const reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
  const myReaction = reactions.find((r) => r.byMe)?.emoji || null;

  return (
    <div
      ref={rowRef}
      id={`msg-${msg.id}`}
      className={`group relative flex flex-col ${isMe ? 'items-end' : 'items-start'} ${
        isGroupedWithPrev ? 'mt-1' : 'mt-3 first:mt-0'
      } ${isHighlighted ? 'hw-msg-highlight' : ''}`}
    >
      {/* Floating glass reaction & edit picker popup (flips below bubble near top so header never clips it) */}
      {pickerOpen && !disabled && (
        <div
          role="toolbar"
          aria-label="React to message"
          className={`hw-glass-popup hw-pop-in absolute z-20 flex items-center gap-1 rounded-full px-2 py-1.5 ${
            placePickerBelow ? 'top-full mt-1' : '-top-12'
          } ${isMe ? 'right-1' : 'left-1'}`}
        >
          {REACTION_EMOJIS.map((emoji) => {
            const active = myReaction === emoji;
            return (
              <button
                key={emoji}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReact(msg.id, emoji);
                  onClosePicker();
                }}
                aria-label={`React with ${emoji}`}
                aria-pressed={active}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-125 active:scale-110"
                style={
                  active
                    ? { backgroundColor: 'var(--hw-surface-muted)' }
                    : undefined
                }
              >
                <GlossyEmoji emoji={emoji} size={24} decorative />
              </button>
            );
          })}
          {isMe && onEdit && (
            <>
              <span
                aria-hidden="true"
                className="mx-0.5 h-5 w-px shrink-0"
                style={{ backgroundColor: 'var(--hw-border)' }}
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClosePicker();
                  onEdit(msg);
                }}
                aria-label="Edit message"
                title="Edit"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full hw-text-muted transition-transform hover:scale-110 active:scale-95"
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}

      <div
        className={`relative flex max-w-[92%] items-center gap-1.5 sm:max-w-[78%] ${
          isMe ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        {/* Swipe-to-reply visual cue */}
        {swipeProgress > 0.08 && (
          <span
            aria-hidden="true"
            className="pointer-events-none flex h-7 w-7 shrink-0 items-center justify-center rounded-full hw-surface-muted"
            style={{
              opacity: swipeProgress,
              transform: `scale(${0.75 + swipeProgress * 0.25})`,
              color: 'var(--hw-accent)',
            }}
          >
            <Reply size={14} />
          </span>
        )}

        {/* Solid unblurred message bubble with tap-to-react & GPU transform-only swipe */}
        <div
          data-msg-bubble="true"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onClick={handleBubbleClick}
          style={{
            transform: swipeOffset !== 0 ? `translateX(${swipeOffset}px)` : undefined,
            transition: isSwiping ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            touchAction: 'pan-y',
          }}
          className={`relative min-w-0 cursor-pointer rounded-[22px] px-3.5 py-2.5 text-sm leading-relaxed ${
            isMe ? 'hw-bubble-me rounded-br-md' : 'hw-bubble-partner rounded-bl-md'
          }`}
        >
          {/* Quoted reply preview inside sent bubble — tap/click scrolls to original */}
          {msg.replyTo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onScrollToMessage(msg.replyTo.id);
              }}
              className="mb-2 block w-full cursor-pointer rounded-xl border-l-3 px-2.5 py-1.5 text-left text-xs transition-opacity hover:opacity-85"
              style={
                isMe
                  ? {
                      borderLeftColor: 'rgba(255, 255, 255, 0.85)',
                      backgroundColor: 'rgba(255, 255, 255, 0.16)',
                      color: 'var(--hw-bubble-me-text)',
                    }
                  : {
                      borderLeftColor: 'var(--hw-accent)',
                      backgroundColor: 'var(--hw-surface-muted)',
                      color: 'var(--hw-text)',
                    }
              }
            >
              <div className="font-semibold opacity-90">
                {msg.replyTo.sender === 'me' ? 'You' : partnerName}
              </div>
              <div className="truncate opacity-80">{renderRichEmojiText(msg.replyTo.text)}</div>
            </button>
          )}

          <div className="whitespace-pre-wrap break-words">{renderRichEmojiText(msg.text)}</div>
        </div>

        {/* Desktop hover & keyboard-focus quick actions (Reply + React) */}
        {!disabled && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePicker();
              }}
              aria-label="React to message"
              title="React"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hw-surface-muted hw-text-muted transition-opacity hover:opacity-90"
            >
              <Smile size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReply(msg);
              }}
              aria-label="Reply to message"
              title="Reply"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hw-surface-muted hw-text-muted transition-opacity hover:opacity-90"
            >
              <Reply size={14} aria-hidden="true" />
            </button>
            {isMe && onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(msg);
                }}
                aria-label="Edit message"
                title="Edit"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hw-surface-muted hw-text-muted transition-opacity hover:opacity-90"
              >
                <Pencil size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Reaction pills tucked neatly under the bubble */}
      {reactions.length > 0 && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-1 ${
            isMe ? 'justify-end pr-1' : 'justify-start pl-1'
          }`}
        >
          {reactions.map((r) => (
            <button
              key={r.emoji}
              type="button"
              disabled={disabled}
              onClick={() => onReact(msg.id, r.emoji)}
              aria-label={
                r.byMe
                  ? `Remove your ${r.emoji} reaction`
                  : `React with ${emojiLabel(r.emoji)}`
              }
              aria-pressed={r.byMe}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-transform active:scale-95 disabled:cursor-default"
              style={{
                backgroundColor: r.byMe ? 'var(--hw-surface)' : 'var(--hw-surface-muted)',
                borderColor: r.byMe ? 'var(--hw-accent)' : 'var(--hw-border)',
                color: 'var(--hw-text)',
              }}
            >
              <GlossyEmoji emoji={r.emoji} size={16} decorative />
              {r.count > 1 && <span className="text-[11px] font-semibold">{r.count}</span>}
            </button>
          ))}
        </div>
      )}

      {(showMeta || (isMe && isSeen)) && (
        <span className="mt-0.5 inline-flex items-center gap-1 px-1.5 text-[11px] hw-text-muted">
          <span>
            {isMe ? 'You' : partnerName} · {formatTime(msg.sentAt)}
            {msg.edited ? ' · Edited' : ''}
          </span>
          {isMe && isSeen && (
            <span
              className="inline-flex items-center gap-0.5 font-semibold"
              style={{ color: 'var(--hw-accent)' }}
            >
              <span>·</span>
              <CheckCheck size={12} aria-hidden="true" />
              <span>Seen</span>
            </span>
          )}
        </span>
      )}
    </div>
  );
}

function emojiLabel(emoji) {
  return emoji;
}
