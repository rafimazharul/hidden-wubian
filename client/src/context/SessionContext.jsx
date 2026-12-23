import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [session, setSession] = useState({
    loading: true,
    wakingUp: false,
    error: null,
    gateVerified: false,
    ageConfirmed: false,
    gatePassedCount: 0,
    gateTotalQuestions: 2,
    banned: false,
    banReason: '',
    restrictedUntil: null,
    maintenanceMode: false,
    maintenanceMessage: '',
    announcement: '',
    voiceEnabled: true,
    campusQuestion: '',
    campusQuestions: [],
  });

  const retryTimerRef = useRef(null);
  const wakeTimerRef = useRef(null);

  const fetchStatus = useCallback(async (isInitial = false) => {
    if (typeof window === 'undefined') return null;

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (wakeTimerRef.current) {
      clearTimeout(wakeTimerRef.current);
    }

    // If Render free tier is cold-starting (> 3.5s), show a calm "Waking up server" message
    wakeTimerRef.current = setTimeout(() => {
      setSession((prev) => (prev.loading ? { ...prev, wakingUp: true } : prev));
    }, 3500);

    try {
      const url = isInitial ? '/api/gate/status?visit=1' : '/api/gate/status';
      const res = await fetch(url, { credentials: 'same-origin' });

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        clearTimeout(wakeTimerRef.current);
        setSession((prev) => ({
          ...prev,
          loading: true,
          wakingUp: true,
          error: null,
        }));
        retryTimerRef.current = setTimeout(() => void fetchStatus(isInitial), 4000);
        return null;
      }

      const data = await res.json();
      clearTimeout(wakeTimerRef.current);

      if (!res.ok) {
        setSession((prev) => ({
          ...prev,
          loading: false,
          wakingUp: false,
          error: data?.error || 'Could not load session status.',
        }));
        return null;
      }

      const next = {
        loading: false,
        wakingUp: false,
        error: null,
        gateVerified: Boolean(data.gateVerified),
        ageConfirmed: Boolean(data.ageConfirmed),
        gatePassedCount: Number(data.gatePassedCount || 0),
        gateTotalQuestions: Number(data.gateTotalQuestions || 0),
        banned: Boolean(data.banned),
        banReason: data.banReason || '',
        restrictedUntil: data.restrictedUntil || null,
        maintenanceMode: Boolean(data.maintenanceMode),
        maintenanceMessage: data.maintenanceMessage || '',
        announcement: data.announcement || '',
        voiceEnabled: data.voiceEnabled !== false,
        campusQuestion: data.campusQuestion || '',
        campusQuestions: Array.isArray(data.campusQuestions) ? data.campusQuestions : [],
      };
      setSession(next);
      return next;
    } catch {
      clearTimeout(wakeTimerRef.current);
      setSession((prev) => ({
        ...prev,
        loading: true,
        wakingUp: true,
        error: null,
      }));
      retryTimerRef.current = setTimeout(() => void fetchStatus(isInitial), 4000);
      return null;
    }
  }, []);

  useEffect(() => {
    void fetchStatus(true);
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (wakeTimerRef.current) clearTimeout(wakeTimerRef.current);
    };
  }, [fetchStatus]);

  return (
    <SessionContext.Provider value={{ session, refreshSession: () => fetchStatus(false) }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
