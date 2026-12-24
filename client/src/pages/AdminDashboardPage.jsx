import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RefreshCw,
  LogOut,
  ShieldAlert,
  Ban,
  Settings,
  BarChart3,
  Eye,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageSquarePlus,
  Trash2,
} from 'lucide-react';
import { AnalyticsTrendChart } from '../components/AnalyticsTrendChart.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'reports', label: 'Reports', icon: ShieldAlert },
  { id: 'feedback', label: 'Feedback', icon: MessageSquarePlus },
  { id: 'bans', label: 'Bans & Blocks', icon: Ban },
  { id: 'controls', label: 'Settings', icon: Settings },
];

function parseWordTextarea(text) {
  return String(text || '')
    .split(/[\n,]+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return String(iso);
  }
}

export function AdminDashboardPage() {
  const navigate = useNavigate();

  const [auth, setAuth] = useState({ loading: true, email: '', csrfToken: '' });
  const [activeTab, setActiveTab] = useState('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [overview, setOverview] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [reports, setReports] = useState([]);
  const [reportFilter, setReportFilter] = useState('open');
  const [evidenceModal, setEvidenceModal] = useState(null);
  const [bannedUsers, setBannedUsers] = useState([]);
  const [restrictedUsers, setRestrictedUsers] = useState([]);
  const [userBlocks, setUserBlocks] = useState([]);
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [feedbackFilter, setFeedbackFilter] = useState('all');

  // Controlled form state for Site & Moderation Controls
  const [campusQuestions, setCampusQuestions] = useState([]);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [wordsEn, setWordsEn] = useState('');
  const [wordsBn, setWordsBn] = useState('');
  const [wordsBanglish, setWordsBanglish] = useState('');
  const [manualBanId, setManualBanId] = useState('');
  const [manualBanReason, setManualBanReason] = useState('');

  const flash = (type, text) => {
    setFeedback({ type, text });
  };

  const adminFetch = useCallback(
    async (url, { method = 'GET', body } = {}) => {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (method !== 'GET' && auth.csrfToken) {
        headers['x-csrf-token'] = auth.csrfToken;
      }

      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      if (res.status === 401) {
        navigate('/archive', { replace: true });
        return { ok: false, data: { error: 'Session expired.' } };
      }

      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, data };
    },
    [auth.csrfToken, navigate]
  );

  const loadAll = useCallback(
    async (statusFilter = reportFilter, fbFilter = feedbackFilter) => {
      setRefreshing(true);
      try {
        const [ov, an, rep, fb, ban, rst, blk] = await Promise.all([
          adminFetch('/api/admin/overview'),
          adminFetch('/api/admin/analytics'),
          adminFetch(`/api/admin/reports?status=${encodeURIComponent(statusFilter)}`),
          adminFetch(`/api/admin/feedback?status=${encodeURIComponent(fbFilter)}`),
          adminFetch('/api/admin/users/banned'),
          adminFetch('/api/admin/users/restricted'),
          adminFetch('/api/admin/blocks'),
        ]);

        if (ov.ok) {
          setOverview(ov.data);
          const qs = Array.isArray(ov.data.config?.campusQuestions)
            ? ov.data.config.campusQuestions.map((q) => ({
                prompt: q.prompt || '',
                options:
                  Array.isArray(q.options) && q.options.length === 4
                    ? [...q.options]
                    : ['', '', '', ''],
                answer: '',
              }))
            : [];
          setCampusQuestions(qs);
          setMaintenanceMode(Boolean(ov.data.config?.maintenanceMode));
          setMaintenanceMessage(ov.data.config?.maintenanceMessage || '');
          setAnnouncement(ov.data.config?.announcement || '');
          setVoiceEnabled(ov.data.config?.voiceEnabled !== false);
          setWordsEn((ov.data.config?.blockedWords?.en || []).join(', '));
          setWordsBn((ov.data.config?.blockedWords?.bn || []).join(', '));
          setWordsBanglish((ov.data.config?.blockedWords?.banglish || []).join(', '));
        }
        if (an.ok) setAnalytics(an.data);
        if (rep.ok) setReports(rep.data.reports || []);
        if (fb.ok) setFeedbackItems(fb.data.feedback || []);
        if (ban.ok) setBannedUsers(ban.data.users || []);
        if (rst.ok) setRestrictedUsers(rst.data.users || []);
        if (blk.ok) setUserBlocks(blk.data.blocks || []);
      } finally {
        setRefreshing(false);
      }
    },
    [adminFetch, reportFilter, feedbackFilter]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/admin/me', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (!data?.authenticated) {
          navigate('/archive', { replace: true });
          return;
        }
        setAuth({
          loading: false,
          email: data.email || '',
          csrfToken: data.csrfToken || '',
        });
      })
      .catch(() => {
        if (active) navigate('/archive', { replace: true });
      });

    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (!auth.loading && auth.csrfToken) {
      void loadAll(reportFilter, feedbackFilter);
    }
  }, [auth.loading, auth.csrfToken, reportFilter, feedbackFilter, loadAll]);

  async function handleLogout() {
    await adminFetch('/api/admin/logout', { method: 'POST', body: {} });
    navigate('/archive', { replace: true });
  }

  async function handleViewEvidence(report) {
    const res = await adminFetch(`/api/admin/reports/${report.id}/evidence`);
    if (res.ok) {
      setEvidenceModal({ report, ...res.data });
    } else {
      flash('error', res.data?.error || 'Could not load report evidence.');
    }
  }

  async function handleResolveReport(reportId, status) {
    const note = window.prompt(`Optional resolution note (${status}):`, '') ?? '';
    const res = await adminFetch(`/api/admin/reports/${reportId}/resolve`, {
      method: 'POST',
      body: { status, resolutionNote: note },
    });
    if (res.ok) {
      flash('ok', `Report marked as ${status}.`);
      setEvidenceModal(null);
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update report.');
    }
  }

  async function handleBanUser(anonId, reasonText) {
    const res = await adminFetch(`/api/admin/users/${encodeURIComponent(anonId)}/ban`, {
      method: 'POST',
      body: { reason: reasonText || 'Community rules violation' },
    });
    if (res.ok) {
      flash('ok', `Banned anonymous user ${anonId.slice(0, 8)}...`);
      setManualBanId('');
      setManualBanReason('');
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not ban user.');
    }
  }

  async function handleUnbanUser(anonId) {
    const res = await adminFetch(`/api/admin/users/${encodeURIComponent(anonId)}/unban`, {
      method: 'POST',
      body: {},
    });
    if (res.ok) {
      flash('ok', `Unbanned anonymous user ${anonId.slice(0, 8)}...`);
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not unban user.');
    }
  }

  async function handleUnrestrictUser(anonId) {
    const res = await adminFetch(`/api/admin/users/${encodeURIComponent(anonId)}/unrestrict`, {
      method: 'POST',
      body: {},
    });
    if (res.ok) {
      flash('ok', `Removed temporary restriction for ${anonId.slice(0, 8)}...`);
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not remove restriction.');
    }
  }

  async function handleRemoveBlock(blockId) {
    const res = await adminFetch(`/api/admin/blocks/${encodeURIComponent(blockId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      flash('ok', 'Block removed — those two users can be matched again.');
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not remove block.');
    }
  }

  async function handleUpdateFeedbackStatus(feedbackId, status) {
    const res = await adminFetch(
      `/api/admin/feedback/${encodeURIComponent(feedbackId)}/status`,
      {
        method: 'POST',
        body: { status },
      }
    );
    if (res.ok) {
      flash('ok', `Feedback marked as ${status}.`);
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update feedback status.');
    }
  }

  async function handleDeleteFeedback(feedbackId) {
    const res = await adminFetch(`/api/admin/feedback/${encodeURIComponent(feedbackId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      flash('ok', 'Feedback deleted.');
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not delete feedback.');
    }
  }

  function updateCampusQuestionField(index, field, value) {
    setCampusQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, [field]: value } : q))
    );
  }

  function updateCampusQuestionOption(qIndex, optIndex, value) {
    setCampusQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const nextOpts = [...q.options];
        nextOpts[optIndex] = value;
        return { ...q, options: nextOpts };
      })
    );
  }

  async function handleSaveCampusGate(e) {
    e.preventDefault();
    const res = await adminFetch('/api/admin/config/campus-gate', {
      method: 'PUT',
      body: { campusQuestions },
    });
    if (res.ok) {
      setCampusQuestions((prev) => prev.map((q) => ({ ...q, answer: '' })));
      flash(
        'ok',
        res.data.answerChanged
          ? 'Campus MCQ questions and answer hashes updated.'
          : 'Campus MCQ questions updated.'
      );
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update campus gate.');
    }
  }

  async function handleSaveMaintenance(e) {
    e.preventDefault();
    const res = await adminFetch('/api/admin/config/maintenance', {
      method: 'PUT',
      body: { maintenanceMode, maintenanceMessage },
    });
    if (res.ok) {
      flash('ok', `Maintenance mode ${maintenanceMode ? 'enabled' : 'disabled'}.`);
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update maintenance mode.');
    }
  }

  async function handleSaveVoiceConfig(e) {
    e.preventDefault();
    const res = await adminFetch('/api/admin/config/voice', {
      method: 'PUT',
      body: { voiceEnabled },
    });
    if (res.ok) {
      flash(
        'ok',
        voiceEnabled
          ? 'Push-to-Talk voice enabled site-wide.'
          : `Push-to-Talk voice disabled (${res.data?.stoppedActive || 0} active stopped).`
      );
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update voice settings.');
    }
  }

  async function handleSaveAnnouncement(e) {
    e.preventDefault();
    const res = await adminFetch('/api/admin/config/announcement', {
      method: 'PUT',
      body: { announcement },
    });
    if (res.ok) {
      flash('ok', announcement ? 'Homepage announcement saved.' : 'Announcement cleared.');
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update announcement.');
    }
  }

  async function handleSaveModeration(e) {
    e.preventDefault();
    const res = await adminFetch('/api/admin/config/moderation', {
      method: 'PUT',
      body: {
        en: parseWordTextarea(wordsEn),
        bn: parseWordTextarea(wordsBn),
        banglish: parseWordTextarea(wordsBanglish),
      },
    });
    if (res.ok) {
      flash('ok', 'Moderation word lists updated and reloaded live.');
      await loadAll();
    } else {
      flash('error', res.data?.error || 'Could not update word lists.');
    }
  }

  if (auth.loading) {
    return (
      <div className="hw-glass mx-auto max-w-lg rounded-[28px] p-8 text-center">
        <Loader2 size={24} className="mx-auto animate-spin" style={{ color: 'var(--hw-accent)' }} aria-hidden="true" />
        <p className="mt-3 text-sm hw-text-muted">Loading archive dashboard...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top admin header */}
      <div className="hw-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Hidden WUBian - Archive Dashboard</h1>
          <p className="text-xs hw-text-muted">
            Signed in as {auth.email} · No access to unreported chats
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadAll()}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
          >
            <LogOut size={14} aria-hidden="true" />
            Logout
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className="hw-glass flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm"
          style={{
            borderColor: feedback.type === 'error' ? 'var(--hw-danger)' : 'var(--hw-accent)',
            color: feedback.type === 'error' ? 'var(--hw-danger)' : 'var(--hw-accent)',
          }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            {feedback.type === 'error' ? (
              <AlertCircle size={16} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback({ type: '', text: '' })}
            className="cursor-pointer text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-opacity ${
                active ? 'hw-btn-primary' : 'hw-glass hw-text-muted hover:opacity-85'
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              {t.label}
              {t.id === 'reports' && (overview?.openReports || 0) > 0 && (
                <span
                  className="ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--hw-danger)', color: '#fff' }}
                >
                  {overview.openReports}
                </span>
              )}
              {t.id === 'feedback' && (overview?.newFeedbackCount || 0) > 0 && (
                <span
                  className="ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--hw-accent)', color: 'var(--hw-accent-contrast)' }}
                >
                  {overview.newFeedbackCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              {
                label: 'Total Chats',
                value: overview?.chatsTotal ?? 0,
                sub: `Random ${overview?.randomChatsTotal ?? 0} · Friend ${overview?.friendChatsTotal ?? 0}`,
                accent: true,
              },
              {
                label: 'Chats Today',
                value: overview?.chatsToday ?? 0,
                sub: 'Started today',
              },
              {
                label: 'Online Users',
                value: overview?.live?.onlineUsers ?? 0,
                sub: `${overview?.live?.activeChats ?? 0} active · ${overview?.live?.waitingUsers ?? 0} waiting`,
                accent: true,
              },
              {
                label: 'Friendships',
                value: overview?.friendshipsTotal ?? 0,
                sub: 'Accepted friends',
              },
              {
                label: 'Open Reports',
                value: overview?.openReports ?? 0,
                sub: `${overview?.bannedUsersCount ?? 0} banned · ${overview?.restrictedUsersCount ?? 0} restricted`,
              },
              {
                label: 'New Feedback',
                value: overview?.newFeedbackCount ?? 0,
                sub: `${overview?.totalFeedbackCount ?? 0} total`,
                accent: (overview?.newFeedbackCount || 0) > 0,
              },
            ].map((card) => (
              <div key={card.label} className="hw-glass rounded-3xl p-4">
                <div className="text-xs hw-text-muted">{card.label}</div>
                <div
                  className="mt-1 text-2xl font-bold"
                  style={card.accent ? { color: 'var(--hw-accent)' } : undefined}
                >
                  {card.value}
                </div>
                {card.sub && (
                  <div className="mt-1 text-[11px] hw-text-muted">{card.sub}</div>
                )}
              </div>
            ))}
          </div>

          <AnalyticsTrendChart analytics={analytics} />
        </div>
      )}

      {/* TAB 2: Reports & Evidence */}
      {activeTab === 'reports' && (
        <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">Reported Conversations</h2>
              <p className="text-xs hw-text-muted">
                Only reported chats appear here. Evidence expires automatically after 30 days.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-full hw-surface-muted p-1">
              {['open', 'resolved', 'dismissed', 'all'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReportFilter(st)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                    reportFilter === st ? 'hw-btn-primary' : 'hw-text-muted'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {reports.length === 0 ? (
            <div className="hw-surface-muted rounded-2xl p-6 text-center text-sm hw-text-muted">
              No {reportFilter === 'all' ? '' : reportFilter} reports found.
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((rep) => (
                <div
                  key={rep.id}
                  className="hw-surface-muted flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full px-2.5 py-0.5 text-xs font-bold uppercase hw-glass">
                        {rep.reason.replace('_', ' ')}
                      </span>
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-medium hw-glass">
                        {rep.chatType}
                      </span>
                      {rep.voiceWasActive && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold hw-glass"
                          style={{ color: 'var(--hw-warm)' }}
                        >
                          Voice was active (no audio)
                        </span>
                      )}
                      <span className="text-xs font-semibold capitalize hw-text-muted">
                        Status: {rep.status}
                      </span>
                      {rep.reportedIsBanned && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: 'var(--hw-danger)', color: '#fff' }}
                        >
                          Reported User Banned
                        </span>
                      )}
                    </div>
                    {rep.note && <p className="text-xs">Note: {rep.note}</p>}
                    <p className="text-[11px] hw-text-muted">
                      Reported ID: <code>{rep.reportedId}</code> · {formatDateTime(rep.createdAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleViewEvidence(rep)}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                      style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                    >
                      <Eye size={14} aria-hidden="true" />
                      Evidence
                    </button>
                    {rep.status === 'open' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleResolveReport(rep.id, 'resolved')}
                          className="hw-btn-primary min-h-9 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveReport(rep.id, 'dismissed')}
                          className="min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                          style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                    {!rep.reportedIsBanned && (
                      <button
                        type="button"
                        onClick={() =>
                          handleBanUser(rep.reportedId, `Report (${rep.reason}): ${rep.note || 'Rule violation'}`)
                        }
                        className="min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
                      >
                        Ban User
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Evidence viewer panel */}
          {evidenceModal && (
            <div className="hw-glass rounded-3xl p-5 space-y-3" style={{ borderColor: 'var(--hw-accent)' }}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">
                  Evidence for Report ({evidenceModal.report.reason.replace('_', ' ')})
                </h3>
                <button
                  type="button"
                  onClick={() => setEvidenceModal(null)}
                  className="cursor-pointer text-xs font-semibold underline"
                >
                  Close
                </button>
              </div>
              {evidenceModal.expired ? (
                <p className="text-xs hw-text-muted">{evidenceModal.message}</p>
              ) : evidenceModal.messages.length === 0 ? (
                <p className="text-xs hw-text-muted">No messages were sent before this report.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {evidenceModal.messages.map((m, i) => (
                    <div key={i} className="hw-surface-muted rounded-xl p-2.5 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span
                          style={{
                            color: m.senderRole === 'reported' ? 'var(--hw-danger)' : 'var(--hw-accent)',
                          }}
                        >
                          {m.senderRole === 'reported' ? 'Reported User' : 'Reporter'}
                        </span>
                        <span className="hw-text-muted">{formatDateTime(m.sentAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words">{m.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 2B: User Feedback */}
      {activeTab === 'feedback' && (
        <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">User Feedback ({feedbackItems.length})</h2>
              <p className="text-xs hw-text-muted">
                Anonymous feedback submitted by students from the site.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-full hw-surface-muted p-1">
              {['all', 'new', 'read', 'resolved'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFeedbackFilter(st)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                    feedbackFilter === st ? 'hw-btn-primary' : 'hw-text-muted'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {feedbackItems.length === 0 ? (
            <div className="hw-surface-muted rounded-2xl p-6 text-center text-sm hw-text-muted">
              No {feedbackFilter === 'all' ? '' : feedbackFilter} feedback yet.
            </div>
          ) : (
            <div className="space-y-3">
              {feedbackItems.map((fb) => (
                <div
                  key={fb.id}
                  className="hw-surface-muted flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5 text-xs sm:text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase hw-glass">
                        {fb.category}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize hw-glass"
                        style={fb.status === 'new' ? { color: 'var(--hw-accent)' } : undefined}
                      >
                        {fb.status}
                      </span>
                      {fb.page && (
                        <span className="font-mono text-[11px] hw-text-muted">{fb.page}</span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {fb.message}
                    </p>
                    <p className="text-[11px] hw-text-muted">
                      From: <code>{fb.anonId}</code> · {formatDateTime(fb.createdAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {fb.status === 'new' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateFeedbackStatus(fb.id, 'read')}
                        className="min-h-8 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold"
                        style={{ borderColor: 'var(--hw-border)', color: 'var(--hw-text)' }}
                      >
                        Mark Read
                      </button>
                    )}
                    {fb.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateFeedbackStatus(fb.id, 'resolved')}
                        className="hw-btn-primary min-h-8 cursor-pointer rounded-full px-3 py-1 text-xs font-bold"
                      >
                        Resolve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteFeedback(fb.id)}
                      aria-label="Delete feedback"
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold"
                      style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Bans */}
      {activeTab === 'bans' && (
        <div className="space-y-5">
          <section className="hw-glass rounded-3xl p-5 sm:p-6">
            <h2 className="text-base font-bold">Ban Anonymous Session</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualBanId.trim()) {
                  void handleBanUser(manualBanId.trim(), manualBanReason.trim());
                }
              }}
              className="mt-4 grid gap-3 sm:grid-cols-3"
            >
              <input
                type="text"
                required
                value={manualBanId}
                onChange={(e) => setManualBanId(e.target.value)}
                placeholder="Anonymous ID..."
                className="hw-input rounded-2xl border px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                maxLength={300}
                value={manualBanReason}
                onChange={(e) => setManualBanReason(e.target.value)}
                placeholder="Ban reason (optional)"
                className="hw-input rounded-2xl border px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                className="min-h-12 cursor-pointer rounded-full px-5 py-2.5 text-sm font-bold text-white"
                style={{ backgroundColor: 'var(--hw-danger)' }}
              >
                Ban User
              </button>
            </form>
          </section>

          <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="text-base font-bold">
                Temporarily Restricted Sessions ({restrictedUsers.length})
              </h2>
              <p className="text-xs hw-text-muted">
                Users currently on a temporary moderation cooldown for repeated offensive messages.
              </p>
            </div>
            {restrictedUsers.length === 0 ? (
              <p className="text-sm hw-text-muted">No users are currently restricted.</p>
            ) : (
              <div className="space-y-2.5">
                {restrictedUsers.map((u) => {
                  const minsLeft = Math.max(
                    1,
                    Math.ceil((new Date(u.restrictedUntil).getTime() - Date.now()) / 60000)
                  );
                  return (
                    <div
                      key={u.anonId}
                      className="hw-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 text-xs sm:text-sm"
                    >
                      <div>
                        <div className="font-mono text-xs font-bold">{u.anonId}</div>
                        <div className="text-xs hw-text-muted">
                          Strikes: {u.moderationStrikes || 0} · ~{minsLeft} min left · Until{' '}
                          {formatDateTime(u.restrictedUntil)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUnrestrictUser(u.anonId)}
                          className="hw-btn-primary min-h-9 cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold"
                        >
                          Remove Restriction
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBanUser(u.anonId, 'Repeated moderation violations')
                          }
                          className="min-h-9 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold"
                          style={{ borderColor: 'var(--hw-danger)', color: 'var(--hw-danger)' }}
                        >
                          Ban
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-bold">Banned Sessions ({bannedUsers.length})</h2>
            {bannedUsers.length === 0 ? (
              <p className="text-sm hw-text-muted">No banned anonymous sessions.</p>
            ) : (
              <div className="space-y-2.5">
                {bannedUsers.map((u) => (
                  <div
                    key={u.anonId}
                    className="hw-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 text-xs sm:text-sm"
                  >
                    <div>
                      <div className="font-mono text-xs font-bold">{u.anonId}</div>
                      <div className="text-xs hw-text-muted">
                        Reason: {u.banReason || 'Rule violation'} · Strikes: {u.moderationStrikes || 0} ·{' '}
                        {formatDateTime(u.bannedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnbanUser(u.anonId)}
                      className="hw-btn-primary min-h-9 cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold"
                    >
                      Unban
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="hw-glass rounded-3xl p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="text-base font-bold">User-to-User Blocks ({userBlocks.length})</h2>
              <p className="text-xs hw-text-muted">
                Unblocking a pair removes their block record so they can be matched again.
              </p>
            </div>
            {userBlocks.length === 0 ? (
              <p className="text-sm hw-text-muted">No active user-to-user blocks.</p>
            ) : (
              <div className="space-y-2.5">
                {userBlocks.map((b) => (
                  <div
                    key={b.id}
                    className="hw-surface-muted flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-mono">
                        <span className="hw-text-muted">Blocker:</span>{' '}
                        <strong>{b.blockerId}</strong>
                      </div>
                      <div className="font-mono">
                        <span className="hw-text-muted">Blocked:</span>{' '}
                        <strong>{b.blockedId}</strong>
                      </div>
                      <div className="text-[11px] hw-text-muted">{formatDateTime(b.createdAt)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveBlock(b.id)}
                      className="hw-btn-primary min-h-9 cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: Site & Moderation Controls */}
      {activeTab === 'controls' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={handleSaveCampusGate} className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold">Campus Gate MCQ Questions ({campusQuestions.length})</h2>
              <p className="text-xs hw-text-muted">
                Students must pass all questions in order. Leave &ldquo;New Correct Answer&rdquo; blank to keep the existing bcrypt hash.
              </p>
            </div>
            <div className="space-y-4">
              {campusQuestions.map((q, qIdx) => (
                <div key={qIdx} className="hw-surface-muted space-y-2.5 rounded-2xl p-3.5">
                  <div className="space-y-1">
                    <label htmlFor={`cfg-q-${qIdx}`} className="block text-xs font-bold">
                      Question {qIdx + 1}
                    </label>
                    <input
                      id={`cfg-q-${qIdx}`}
                      type="text"
                      required
                      maxLength={240}
                      value={q.prompt}
                      onChange={(e) => updateCampusQuestionField(qIdx, 'prompt', e.target.value)}
                      className="hw-input w-full rounded-xl border px-3 py-2 text-xs sm:text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => (
                      <input
                        key={optIdx}
                        type="text"
                        required
                        maxLength={80}
                        value={opt}
                        onChange={(e) => updateCampusQuestionOption(qIdx, optIdx, e.target.value)}
                        placeholder={`Option ${optIdx + 1}`}
                        className="hw-input w-full rounded-xl border px-2.5 py-1.5 text-xs"
                      />
                    ))}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`cfg-ans-${qIdx}`} className="block text-[11px] font-semibold hw-text-muted">
                      New Correct Answer (optional — must match one of the 4 options)
                    </label>
                    <select
                      id={`cfg-ans-${qIdx}`}
                      value={q.answer}
                      onChange={(e) => updateCampusQuestionField(qIdx, 'answer', e.target.value)}
                      className="hw-input w-full rounded-xl border px-3 py-1.5 text-xs"
                    >
                      <option value="">Keep current answer hash</option>
                      {q.options.filter(Boolean).map((opt, optIdx) => (
                        <option key={optIdx} value={opt}>
                          Set correct answer: {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="submit"
              className="hw-btn-primary min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-xs font-bold"
            >
              Save Campus Gate Questions
            </button>
          </form>

          <div className="space-y-5">
            <form onSubmit={handleSaveMaintenance} className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold">Maintenance Mode</h2>
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="h-5 w-5 cursor-pointer"
                />
                <span>Enable Maintenance Mode (pauses campus gate & chat)</span>
              </label>
              <input
                type="text"
                maxLength={300}
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                placeholder="Maintenance message shown to students..."
                className="hw-input w-full rounded-2xl border px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                className="hw-btn-primary min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-xs font-bold"
              >
                Save Maintenance Settings
              </button>
            </form>

            <form onSubmit={handleSaveAnnouncement} className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold">Homepage Announcement</h2>
              <input
                type="text"
                maxLength={300}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Leave blank to hide banner on landing page..."
                className="hw-input w-full rounded-2xl border px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                className="hw-btn-primary min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-xs font-bold"
              >
                Save Announcement
              </button>
            </form>

            <form onSubmit={handleSaveVoiceConfig} className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold">Push-to-Talk Voice (Walkie-Talkie)</h2>
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={voiceEnabled}
                  onChange={(e) => setVoiceEnabled(e.target.checked)}
                  className="h-5 w-5 cursor-pointer"
                />
                <span>Allow optional Push-to-Talk voice in chats (turning off stops active voice)</span>
              </label>
              <button
                type="submit"
                className="hw-btn-primary min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-xs font-bold"
              >
                Save Voice Setting
              </button>
            </form>
          </div>

          <form
            onSubmit={handleSaveModeration}
            className="hw-glass rounded-3xl p-5 sm:p-6 space-y-4 lg:col-span-2"
          >
            <div>
              <h2 className="text-base font-bold">Moderation Word Lists (English, Bangla, Banglish)</h2>
              <p className="text-xs hw-text-muted">
                Separate words or phrases with commas or new lines. Changes apply immediately to
                both random and friend chats.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="words-en" className="block text-xs font-semibold">
                  English ({parseWordTextarea(wordsEn).length})
                </label>
                <textarea
                  id="words-en"
                  rows={5}
                  value={wordsEn}
                  onChange={(e) => setWordsEn(e.target.value)}
                  className="hw-input w-full rounded-2xl border p-3 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="words-bn" className="block text-xs font-semibold">
                  Bangla ({parseWordTextarea(wordsBn).length})
                </label>
                <textarea
                  id="words-bn"
                  rows={5}
                  value={wordsBn}
                  onChange={(e) => setWordsBn(e.target.value)}
                  className="hw-input w-full rounded-2xl border p-3 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="words-banglish" className="block text-xs font-semibold">
                  Banglish ({parseWordTextarea(wordsBanglish).length})
                </label>
                <textarea
                  id="words-banglish"
                  rows={5}
                  value={wordsBanglish}
                  onChange={(e) => setWordsBanglish(e.target.value)}
                  className="hw-input w-full rounded-2xl border p-3 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="hw-btn-primary min-h-11 cursor-pointer rounded-full px-5 py-2.5 text-xs font-bold"
            >
              Save & Reload Moderation Filter
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
