import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Check, X, MessageSquareText } from 'lucide-react';
import { BrandLogo } from './BrandLogo.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';
import { SaveFriendChatDialog } from './SaveFriendChatDialog.jsx';
import { FeedbackDialog } from './FeedbackDialog.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { usePageMeta } from '../hooks/usePageMeta.js';

export function Layout({ children }) {
  usePageMeta();
  const {
    phase,
    chatMeta,
    partnerTyping,
    socketConnected,
    onlineCount,
    incomingInvites,
    emitWithAck,
    savePromptFriend,
    respondSaveFriendChat,
  } = useSocket();
  const navigate = useNavigate();
  const location = useLocation();
  const isChatRoute = location.pathname === '/chat';
  const isArchiveRoute = location.pathname.startsWith('/archive');
  const isMobileActiveChat = isChatRoute && phase === 'chatting';
  const [iosViewport, setIosViewport] = useState(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOpenFeedback = () => setFeedbackOpen(true);
    window.addEventListener('hw:open-feedback', onOpenFeedback);
    return () => window.removeEventListener('hw:open-feedback', onOpenFeedback);
  }, []);

  // Android Chrome handles keyboard cleanly via interactive-widget=resizes-content + inset-0.
  // Only apply visualViewport top/height when visualViewport diverges from layout viewport (iOS Safari).
  useEffect(() => {
    if (!isChatRoute || typeof window === 'undefined' || !window.visualViewport) {
      setIosViewport(null);
      return undefined;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      const diverged = Math.abs(window.innerHeight - vv.height) > 80 || vv.offsetTop > 0;
      if (diverged) {
        setIosViewport({
          top: Math.max(0, Math.floor(vv.offsetTop)),
          height: Math.floor(vv.height),
        });
      } else {
        setIosViewport(null);
      }
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [isChatRoute]);

  const navClass = ({ isActive }) =>
    `relative rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium transition-opacity ${
      isActive ? 'hw-surface-muted font-semibold' : 'hw-text-muted hover:opacity-80'
    }`;

  async function handleAcceptBanner(inviteId) {
    const res = await emitWithAck('friend:invite_respond', { inviteId, accept: true });
    if (res?.ok) {
      navigate('/chat');
    }
  }

  async function handleDeclineBanner(inviteId) {
    await emitWithAck('friend:invite_respond', { inviteId, accept: false });
  }

  return (
    <div
      className={
        isChatRoute
          ? 'fixed inset-0 flex flex-col overflow-hidden'
          : 'relative flex min-h-dvh flex-col'
      }
      style={
        isChatRoute && iosViewport
          ? { top: `${iosViewport.top}px`, bottom: 'auto', height: `${iosViewport.height}px` }
          : undefined
      }
    >
      {/* CSS-only ambient gradient, blurred color blobs, and faint chat pattern */}
      <div className="hw-ambient-bg" aria-hidden="true">
        <div className="hw-ambient-blob hw-ambient-blob-1" />
        <div className="hw-ambient-blob hw-ambient-blob-2" />
        <div className="hw-ambient-blob hw-ambient-blob-3" />
        <div className="hw-ambient-pattern" />
      </div>

      {/* Sticky/Fixed iPhone Control Center glass header */}
      <header className="hw-glass-header sticky top-0 z-30 shrink-0">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 sm:py-3">
          <Link to="/" className="min-w-0 no-underline" style={{ color: 'inherit' }}>
            {/* Desktop (md+): standard BrandLogo */}
            <span className="hidden md:inline-flex">
              <BrandLogo size={32} />
            </span>

            {/* Mobile (< md): shows "WUBian typing..." when partner is typing in active chat, otherwise BrandLogo with subtitle on 1 line + compact active count */}
            <span className="inline-flex items-center gap-2 select-none md:hidden">
              <BrandLogo size={30} showWordmark={false} />
              {isMobileActiveChat && partnerTyping ? (
                <span
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 text-[14px] font-bold tracking-tight whitespace-nowrap animate-pulse"
                  style={{ color: 'var(--hw-accent)' }}
                >
                  {chatMeta?.type === 'friend' && chatMeta?.partnerLabel
                    ? `${chatMeta.partnerLabel} typing...`
                    : 'WUBian typing...'}
                </span>
              ) : (
                <span className="flex flex-col leading-tight">
                  <span className="text-[14.5px] font-bold tracking-tight whitespace-nowrap leading-tight">
                    Hidden WUBian
                  </span>
                  <span className="text-[9px] font-medium hw-text-muted whitespace-nowrap leading-tight">
                    Anonymous Campus Chat
                  </span>
                  {socketConnected && (
                    <span
                      className="mt-1 inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold whitespace-nowrap leading-none"
                      style={{
                        borderColor: 'var(--hw-accent)',
                        color: 'var(--hw-accent)',
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: 'var(--hw-accent)' }}
                        aria-hidden="true"
                      />
                      <span>{onlineCount} active</span>
                    </span>
                  )}
                </span>
              )}
            </span>
          </Link>

          {/* On mobile during active chat, ChatPage portals ONLY Add Friend icon, Voice & Hamburger here */}
          {isMobileActiveChat && (
            <div
              id="hw-mobile-chat-header-slot"
              className="flex items-center gap-1.5 md:hidden"
            />
          )}

          <nav
            aria-label="Main navigation"
            className={`${isMobileActiveChat ? 'hidden md:flex' : 'flex'} items-center gap-0.5 sm:gap-1.5`}
          >
            {!isArchiveRoute && (
              <>
                <NavLink to="/chat" className={navClass}>
                  Chat
                </NavLink>
                <NavLink to="/friends" className={navClass}>
                  Friends
                  {incomingInvites.length > 0 && (
                    <span
                      aria-label={`${incomingInvites.length} pending friend chat invite`}
                      className="ml-1 inline-block h-2 w-2 rounded-full align-middle"
                      style={{ backgroundColor: 'var(--hw-accent)' }}
                    />
                  )}
                </NavLink>
                <NavLink
                  to="/about"
                  className={`${navClass({ isActive: location.pathname === '/about' })} hidden sm:inline-block`}
                >
                  About
                </NavLink>
                <NavLink
                  to="/faq"
                  className={`${navClass({ isActive: location.pathname === '/faq' || location.pathname === '/rules' })} hidden sm:inline-block`}
                >
                  FAQ
                </NavLink>
                <NavLink
                  to="/privacy"
                  className={`${navClass({ isActive: location.pathname === '/privacy' })} hidden md:inline-block`}
                >
                  Privacy
                </NavLink>
              </>
            )}
            <ThemeToggle />
          </nav>
        </div>
      </header>

      {/* Real-time incoming friend chat invite glass banner */}
      {incomingInvites.length > 0 && (
        <div role="status" aria-live="polite" className="hw-glass-header z-20 shrink-0 px-4 py-2.5">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="inline-flex items-center gap-2 font-semibold">
              <MessageSquareText size={16} style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
              {incomingInvites[0].label} invited you to a private friend chat!
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleAcceptBanner(incomingInvites[0].inviteId)}
                className="hw-btn-primary inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold"
              >
                <Check size={14} aria-hidden="true" />
                Accept
              </button>
              <button
                type="button"
                onClick={() => handleDeclineBanner(incomingInvites[0].inviteId)}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
              >
                <X size={14} aria-hidden="true" />
                Decline
              </button>
            </div>
          </div>
        </div>
      )}

      {isChatRoute ? (
        <main className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden px-2 pt-1.5 pb-1.5 sm:px-4 sm:pt-2.5 sm:pb-3">
          {children}
        </main>
      ) : (
        <>
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-7 sm:py-12">{children}</main>
          <footer className="py-6 text-center text-xs hw-text-muted">
            <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-2 px-4 sm:flex-row">
              <span>Hidden WUBian - Campus Students Only</span>
              <div className="flex flex-wrap items-center justify-center gap-4">
                <Link to="/about" className="underline-offset-4 hover:underline" style={{ color: 'inherit' }}>
                  About
                </Link>
                <Link to="/faq" className="underline-offset-4 hover:underline" style={{ color: 'inherit' }}>
                  Help
                </Link>
                <Link to="/privacy" className="underline-offset-4 hover:underline" style={{ color: 'inherit' }}>
                  Privacy Policy
                </Link>
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  className="cursor-pointer bg-transparent p-0 text-xs underline-offset-4 hover:underline"
                  style={{ color: 'inherit' }}
                >
                  Feedback
                </button>
                <span className="opacity-55 transition-opacity hover:opacity-90">
                  Developed by{' '}
                  <a
                    href="https://github.com/rafimazharul"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline-offset-4 hover:underline"
                    style={{ color: 'inherit' }}
                  >
                    @rafimazharul
                  </a>
                </span>
                <Link
                  to="/archive"
                  rel="nofollow"
                  className="opacity-55 underline-offset-4 transition-opacity hover:opacity-90 hover:underline"
                  style={{ color: 'inherit' }}
                >
                  Archive
                </Link>
              </div>
            </div>
          </footer>
        </>
      )}

      {!isArchiveRoute && (
        <>
          <SaveFriendChatDialog
            open={Boolean(savePromptFriend)}
            friendLabel={savePromptFriend?.label}
            onChoose={(shouldSave) => void respondSaveFriendChat(shouldSave)}
          />
          <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        </>
      )}
    </div>
  );
}
