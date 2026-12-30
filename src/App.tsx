import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Loader2,
  Menu,
  MoreHorizontal,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  ApprovalStatus,
  BriefRecord,
  BriefSummary,
  ClientReviewStatus,
  DeliverableItem,
  DeveloperNotification,
  EditableBriefSections,
  FeedbackResolution,
  SafeUserProfile,
  UpdateItemRequest,
} from '../shared/types.js';
import { AuthModal } from './components/AuthModal.js';

import { DashboardView, type DashboardTotals } from './components/DashboardView.js';
import { LandingPage } from './components/LandingPage.js';

import { RulesOverviewModal } from './components/RulesOverviewModal.js';
import { Sidebar, type AppView } from './components/Sidebar.js';
import { formatAgreedBriefMarkdown, formatRelativeTime } from './utils/safety.js';

const ClientPortalPage = lazy(() =>
  import('./components/ClientPortalPage.js').then((m) => ({ default: m.ClientPortalPage }))
);
const TrustLabView = lazy(() =>
  import('./components/TrustLabView.js').then((m) => ({ default: m.TrustLabView }))
);
const NewRequestView = lazy(() =>
  import('./components/NewRequestView.js').then((m) => ({ default: m.NewRequestView }))
);
const BriefWorkspace = lazy(() =>
  import('./components/BriefWorkspace.js').then((m) => ({ default: m.BriefWorkspace }))
);

const EMPTY_TOTALS: DashboardTotals = {
  briefs: 0,
  requirements: 0,
  confirmed: 0,
  unclear: 0,
  missing: 0,
  conflicts: 0,
  clientConfirmed: 0,
  clarificationRequests: 0,
  suggestedChanges: 0,
  pendingClientFeedback: 0,
};

type SaveState = 'idle' | 'saving' | 'saved';

export default function App() {
  const [summaries, setSummaries] = useState<BriefSummary[]>([]);
  const [totals, setTotals] = useState<DashboardTotals>(EMPTY_TOTALS);
  const [activeBrief, setActiveBrief] = useState<BriefRecord | null>(null);
  const [view, setView] = useState<AppView>('landing');
  const [demoMode, setDemoMode] = useState(false);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMergingReply, setIsMergingReply] = useState(false);
  const [isAnalyzingScope, setIsAnalyzingScope] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [workspaceInitialMode, setWorkspaceInitialMode] = useState<'canvas' | 'scope-guard' | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [toast, setToast] = useState<string | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Optional developer auth (in-memory only — never stored in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<SafeUserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Developer notifications for client portal activity
  const [notifications, setNotifications] = useState<DeveloperNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);

  // Check if opened on an isolated Client Collaboration Portal route (/client-review/:token or legacy /review/:token)
  const portalToken = useMemo(() => {
    const match = window.location.pathname.match(/^\/(?:client-review|review)\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]) : null;
  }, []);

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}): HeadersInit => ({
      ...extra,
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    }),
    [authToken]
  );

  const activeSummaries = useMemo(() => summaries.filter((b) => !b.trashedAt), [summaries]);
  const trashedSummaries = useMemo(() => summaries.filter((b) => Boolean(b.trashedAt)), [summaries]);

  const notify = useCallback((msg: string) => setToast(msg), []);

  const markSaved = useCallback(() => {
    setSaveState('saved');
    const t = setTimeout(() => setSaveState((prev) => (prev === 'saved' ? 'idle' : prev)), 2200);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (activeBrief) {
      setTitleDraft(activeBrief.title);
    }
  }, [activeBrief]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRulesOpen(false);
        setMobileMenuOpen(false);
        setMoreMenuOpen(false);
        setNotifOpen(false);
        setAuthModalOpen(false);
        setEditingTitle(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const fetchSummaries = useCallback(async (): Promise<BriefSummary[]> => {
    const res = await fetch('/api/briefs', { headers: authHeaders() });
    if (!res.ok) throw new Error('Unable to load saved briefs.');
    const data = (await res.json()) as { briefs: BriefSummary[]; totals?: DashboardTotals };
    setSummaries(data.briefs);
    if (data.totals) setTotals(data.totals);
    return data.briefs;
  }, [authHeaders]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications', { headers: authHeaders() });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications: DeveloperNotification[];
        unreadCount: number;
      };
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // ignore transient network errors
    }
  }, [authHeaders]);

  const openBrief = useCallback(
    async (id: string) => {
      setLoadingBrief(true);
      setView('workspace');
      setWorkspaceInitialMode('canvas');
      setDemoMode(false);
      setSubmitError(null);
      setReplyError(null);
      setScopeError(null);
      setEditingTitle(false);
      setSaveState('idle');
      try {
        const res = await fetch(`/api/briefs/${encodeURIComponent(id)}`, {
          headers: authHeaders(),
        });
        if (!res.ok) throw new Error('Could not open this brief.');
        const data = (await res.json()) as { brief: BriefRecord };
        setActiveBrief(data.brief);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load brief.');
      } finally {
        setLoadingBrief(false);
      }
    },
    [authHeaders, notify]
  );

  useEffect(() => {
    if (portalToken) return;
    fetchSummaries().catch(() => {});
    fetchNotifications().catch(() => {});
  }, [portalToken, fetchSummaries, fetchNotifications]);

  const handleCreateBrief = async (text: string, mode: 'gemini' | 'rule-based' = 'gemini') => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch('/api/briefs', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text, mode }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) {
        throw new Error(data.error || 'Could not analyze the client message.');
      }
      setActiveBrief(data.brief);
      setDemoMode(false);
      setView('workspace');
      setSaveState('saved');
      await fetchSummaries();
      notify(
        mode === 'rule-based'
          ? 'Analyzed with rule-based fallback and quote checks.'
          : 'Brief created with verified client quotes.'
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Something went wrong. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTryDemo = async (variant: 'vague' | 'bakery') => {
    setSubmitError(null);
    try {
      const res = await fetch('/api/briefs/sample', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ variant }),
      });
      const data = (await res.json()) as { brief?: BriefRecord };
      if (!res.ok || !data.brief) throw new Error('Could not load demo brief.');
      setActiveBrief(data.brief);
      setWorkspaceInitialMode('canvas');
      setDemoMode(true);
      setView('workspace');
      await fetchSummaries();
      notify('Guided 10-step demo launched — click Next to walk through.');
    } catch {
      notify('Could not open demo brief.');
    }
  };

  const handleLaunchScopeGuardDemo = async () => {
    setScopeError(null);
    try {
      const res = await fetch('/api/briefs/scope-guard-demo', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { brief?: BriefRecord };
      if (!res.ok || !data.brief) throw new Error('Could not launch Scope Guard demo.');
      setActiveBrief(data.brief);
      setDemoMode(false);
      setWorkspaceInitialMode('scope-guard');
      setView('workspace');
      await fetchSummaries();
      notify('Approved bakery baseline loaded — click "Load bakery change request" to test Scope Guard.');
    } catch {
      notify('Could not launch Scope Guard demo.');
    }
  };

  const handleLaunchHackathonDemo = async () => {
    try {
      const res = await fetch('/api/demo/seed', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { brief?: BriefRecord };
      if (!res.ok || !data.brief) throw new Error('Could not launch showcase demo.');
      setActiveBrief(data.brief);
      setDemoMode(false);
      setWorkspaceInitialMode('canvas');
      setView('workspace');
      await fetchSummaries();
      notify('Hackathon Showcase loaded — verified quotes, contradiction, baseline v1 & scope change ready.');
    } catch {
      notify('Could not launch Hackathon Showcase demo.');
    }
  };

  const handleResetDemoData = async () => {
    try {
      const res = await fetch('/api/demo/reset', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        removedDemoCount?: number;
        preservedRealCount?: number;
      };
      if (!res.ok || !data.ok) throw new Error('Reset failed');
      await fetchSummaries();
      notify(
        `Demo data reset (${data.removedDemoCount ?? 0} demo item(s) refreshed; ${data.preservedRealCount ?? 0} real project(s) kept safe).`
      );
    } catch {
      notify('Could not reset demo data.');
    }
  };

  const handleRenameBrief = async () => {
    setEditingTitle(false);
    if (!activeBrief) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === activeBrief.title) {
      setTitleDraft(activeBrief.title);
      return;
    }
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: trimmed }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not rename brief.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
    } catch (err) {
      setTitleDraft(activeBrief.title);
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Could not rename brief.');
    }
  };

  const handleSaveItemEdit = async (itemId: string, patch: UpdateItemRequest) => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/items/${encodeURIComponent(itemId)}`,
        {
          method: 'PATCH',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(patch),
        }
      );
      const data = (await res.json()) as {
        brief?: BriefRecord;
        item?: { downgradeReason?: string | null };
        error?: string;
      };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not save edit.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      if (patch.resolveContradiction) {
        notify('Conflict resolution saved.');
      } else if (data.item?.downgradeReason && patch.label === 'confirmed') {
        notify('Kept as Unclear — exact quote required for Confirmed.');
      } else {
        notify('Saved and re-verified.');
      }
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to update item.');
    }
  };

  const handleSaveDeliverables = async (deliverables: DeliverableItem[]) => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/deliverables`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ deliverables }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not save deliverables.');
      setActiveBrief(data.brief);
      markSaved();
    } catch {
      setSaveState('idle');
      notify('Failed to update deliverables.');
    }
  };

  const handleSaveBriefSections = async (sections: Partial<EditableBriefSections>) => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/sections`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sections }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not save project brief.');
      setActiveBrief(data.brief);
      markSaved();
      notify('Project brief saved.');
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to save project brief.');
    }
  };

  const handleAddItem = async (payload: {
    category: string;
    value: string;
    sourceQuote?: string;
    categoryKey?: string;
  }): Promise<boolean> => {
    if (!activeBrief) return false;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/items`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        brief?: BriefRecord;
        item?: { label?: string };
        error?: string;
      };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not add requirement.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify(
        data.item?.label === 'confirmed'
          ? 'Added requirement with verified client quote & new version.'
          : 'Added requirement as Unclear (no verbatim client quote).'
      );
      return true;
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to add requirement.');
      return false;
    }
  };

  const handleRemoveItem = async (itemId: string): Promise<void> => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/items/${encodeURIComponent(itemId)}`,
        {
          method: 'DELETE',
          headers: authHeaders(),
        }
      );
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not remove requirement.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify('Requirement removed & new version recorded.');
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to remove requirement.');
    }
  };

  const handleSaveVersion = async (summary?: string) => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/versions`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ summary }),
      });
      const data = (await res.json()) as {
        brief?: BriefRecord;
        duplicatePrevented?: boolean;
        error?: string;
      };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not save version.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify(
        data.duplicatePrevented
          ? 'Brief matches latest snapshot — no duplicate version created.'
          : `Saved Version ${data.brief.versions.length} snapshot.`
      );
    } catch {
      setSaveState('idle');
      notify('Could not save version snapshot.');
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (!activeBrief) return null;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/versions/${versionNumber}/restore`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ confirmed: true }),
        }
      );
      const data = (await res.json()) as {
        brief?: BriefRecord;
        requiresClientReapproval?: boolean;
        revertedSummary?: string;
        error?: string;
      };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not restore version.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify(
        data.requiresClientReapproval
          ? `Restored v${versionNumber} as v${data.brief.versions.length}. Client re-approval required for updated baseline.`
          : `Restored v${versionNumber} safely as new Version ${data.brief.versions.length}.`
      );
      return {
        requiresClientReapproval: data.requiresClientReapproval,
        revertedSummary: data.revertedSummary,
      };
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to restore version.');
      return null;
    }
  };

  const handleRecordExport = async (format: 'markdown' | 'pdf') => {
    if (!activeBrief) return;
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/exports`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ format }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { brief?: BriefRecord };
      if (data.brief) setActiveBrief(data.brief);
    } catch {
      // non-blocking export logging
    }
  };

  const handleUpdateQuestion = async (
    questionId: string,
    patch: { answered?: boolean; text?: string }
  ) => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/questions/${encodeURIComponent(questionId)}`,
        {
          method: 'PATCH',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(patch),
        }
      );
      const data = (await res.json()) as { brief?: BriefRecord };
      if (res.ok && data.brief) {
        setActiveBrief(data.brief);
        markSaved();
      }
    } catch {
      setSaveState('idle');
      notify('Could not update question.');
    }
  };

  const handleMergeReply = async (
    text: string,
    mode: 'gemini' | 'rule-based' = 'gemini'
  ): Promise<boolean> => {
    if (!activeBrief) return false;
    setIsMergingReply(true);
    setReplyError(null);
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/reply`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text, mode }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) {
        throw new Error(data.error || 'Could not merge client reply.');
      }
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify('Reply merged — check Before & After diff and Clarity Score.');
      return true;
    } catch (err) {
      setSaveState('idle');
      setReplyError(err instanceof Error ? err.message : 'Failed to merge client reply.');
      return false;
    } finally {
      setIsMergingReply(false);
    }
  };

  const handleAnalyzeScopeChange = async (
    text: string,
    mode: 'gemini' | 'rule-based' = 'gemini'
  ): Promise<boolean> => {
    if (!activeBrief) return false;
    setIsAnalyzingScope(true);
    setScopeError(null);
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/scope-changes`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text, mode }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; summary?: string; error?: string };
      if (!res.ok || !data.brief) {
        throw new Error(data.error || 'Could not analyze change request.');
      }
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
      notify(data.summary || 'Change request classified against approved scope.');
      return true;
    } catch (err) {
      setSaveState('idle');
      setScopeError(err instanceof Error ? err.message : 'Unable to analyze change request.');
      return false;
    } finally {
      setIsAnalyzingScope(false);
    }
  };

  const handleUpdateScopeChange = async (
    changeId: string,
    patch: Record<string, unknown>
  ): Promise<void> => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/scope-changes/${encodeURIComponent(changeId)}`,
        {
          method: 'PATCH',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(patch),
        }
      );
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not update change request.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to update change request.');
    }
  };

  const handleUpdateApproval = async (status: ApprovalStatus, note?: string): Promise<void> => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/approval`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status, note, source: 'Client Alignment Mode' }),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not update approval status.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to update approval status.');
    }
  };

  const handleSubmitClientReview = async (payload: {
    targetId: string;
    targetLabel: string;
    targetType: 'item' | 'deliverable' | 'change';
    status: ClientReviewStatus;
    comment: string;
  }): Promise<void> => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/client-review`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not save client review.');
      setActiveBrief(data.brief);
      markSaved();
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to save client response.');
    }
  };

  const handleCreateReviewLink = async (payload: {
    label: string;
    clientName: string;
    clientEmail: string;
    expiresInDays: number;
  }): Promise<{ reviewUrl: string } | null> => {
    if (!activeBrief) return null;
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(activeBrief.id)}/review-links`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        brief?: BriefRecord;
        reviewUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.brief || !data.reviewUrl) {
        throw new Error(data.error || 'Could not generate review link.');
      }
      setActiveBrief(data.brief);
      await fetchSummaries();
      return { reviewUrl: data.reviewUrl };
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not generate review link.');
      return null;
    }
  };

  const handleRevokeReviewLink = async (linkId: string): Promise<void> => {
    if (!activeBrief) return;
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/review-links/${encodeURIComponent(linkId)}`,
        {
          method: 'DELETE',
          headers: authHeaders(),
        }
      );
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) throw new Error(data.error || 'Could not revoke link.');
      setActiveBrief(data.brief);
      await fetchSummaries();
      notify('Review link revoked.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to revoke review link.');
    }
  };

  const handleRegenerateReviewLink = async (
    linkId: string
  ): Promise<{ reviewUrl: string } | null> => {
    if (!activeBrief) return null;
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/review-links/${encodeURIComponent(linkId)}/regenerate`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ expiresInDays: 7 }),
        }
      );
      const data = (await res.json()) as {
        brief?: BriefRecord;
        reviewUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.brief || !data.reviewUrl) {
        throw new Error(data.error || 'Could not regenerate review link.');
      }
      setActiveBrief(data.brief);
      await fetchSummaries();
      return { reviewUrl: data.reviewUrl };
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to regenerate review link.');
      return null;
    }
  };

  const handleRespondToClientFeedback = async (payload: {
    targetId: string;
    resolution: FeedbackResolution;
    response?: string;
    updateRequirement?: boolean;
  }): Promise<void> => {
    if (!activeBrief) return;
    setSaveState('saving');
    try {
      const res = await fetch(
        `/api/briefs/${encodeURIComponent(activeBrief.id)}/feedback/${encodeURIComponent(payload.targetId)}/respond`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            resolution: payload.resolution,
            response: payload.response,
            updateRequirement: payload.updateRequirement,
          }),
        }
      );
      const data = (await res.json()) as { brief?: BriefRecord; error?: string };
      if (!res.ok || !data.brief) {
        throw new Error(data.error || 'Could not respond to client feedback.');
      }
      setActiveBrief(data.brief);
      await fetchSummaries();
      markSaved();
    } catch (err) {
      setSaveState('idle');
      notify(err instanceof Error ? err.message : 'Failed to save feedback response.');
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      const res = await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: authHeaders(),
      });
      if (!res.ok) return;
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: authHeaders(),
      });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setCurrentUser(null);
    setActiveBrief(null);
    setView('dashboard');
    notify('Signed out.');
  };

  const handleMoveToTrash = async (id: string) => {
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error('Could not move brief to trash.');
      const nextList = await fetchSummaries();
      const remainingActive = nextList.filter((b) => !b.trashedAt);
      if (activeBrief?.id === id) {
        setActiveBrief(null);
        setView(remainingActive.length > 0 ? 'dashboard' : 'new');
      }
      setMoreMenuOpen(false);
      notify('Moved to Trash — you can restore it anytime.');
    } catch {
      notify('Unable to move brief to Trash.');
    }
  };

  const handleRestoreBrief = async (id: string) => {
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error('Could not restore brief.');
      await fetchSummaries();
      notify('Brief restored to All Briefs.');
    } catch {
      notify('Unable to restore brief.');
    }
  };

  const handlePermanentDeleteBrief = async (id: string) => {
    try {
      const res = await fetch(`/api/briefs/${encodeURIComponent(id)}?permanent=true`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error('Could not permanently delete brief.');
      await fetchSummaries();
      if (activeBrief?.id === id) setActiveBrief(null);
      notify('Brief permanently deleted.');
    } catch {
      notify('Unable to delete brief permanently.');
    }
  };

  const handleCopyBriefMarkdown = async () => {
    if (!activeBrief) return;
    setMoreMenuOpen(false);
    try {
      await navigator.clipboard.writeText(formatAgreedBriefMarkdown(activeBrief));
      handleRecordExport('markdown').catch(() => {});
      notify('Brief copied as Markdown.');
    } catch {
      notify('Could not access clipboard.');
    }
  };

  // Completely isolated Client Collaboration Portal route (/client-review/:token or legacy /review/:token)
  if (portalToken) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[var(--color-ivory)] text-xs text-[var(--color-ink-muted)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-accent)]" />
            Loading secure client review portal…
          </div>
        }
      >
        <ClientPortalPage token={portalToken} />
      </Suspense>
    );
  }

  if (view === 'landing') {
    return (
      <div className="h-full overflow-y-auto">
        <LandingPage
          onAnalyzeRequest={() => {
            setSubmitError(null);
            setView('new');
          }}
          onTryDemo={handleTryDemo}
          onOpenWorkspace={() => setView('dashboard')}
        />
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 rounded-lg bg-[var(--color-navy)] px-4 py-2.5 text-xs font-medium text-white shadow-lg"
          >
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--color-canvas)]">
      <Sidebar
        briefs={activeSummaries}
        trashedCount={trashedSummaries.length}
        activeBriefId={activeBrief?.id ?? null}
        view={view}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onGoLanding={() => setView('landing')}
        onGoDashboard={() => {
          fetchSummaries().catch(() => {});
          setView('dashboard');
        }}
        onGoTrash={() => {
          fetchSummaries().catch(() => {});
          setView('trash');
        }}
        onGoTrustLab={() => setView('trust-lab')}
        onSelectBrief={openBrief}
        onNewRequest={() => {
          setSubmitError(null);
          setView('new');
        }}
        onOpenDemo={() => handleTryDemo('bakery')}
        onDeleteBrief={handleMoveToTrash}
        onOpenRules={() => setRulesOpen(true)}
        currentUser={currentUser}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="flex min-w-0 flex-1 flex-col h-full overflow-hidden">
        {/* Top Contextual Project Header */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-ivory-bright)] px-4 sm:px-5 shrink-0 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)] shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <button
                type="button"
                onClick={() => setView('dashboard')}
                className="hidden sm:inline text-[var(--color-ink-subtle)] hover:text-[var(--color-ink)] whitespace-nowrap shrink-0"
              >
                Projects
              </button>
              <span className="hidden sm:inline text-[var(--color-hairline-strong)]" aria-hidden="true">/</span>

              {view === 'workspace' && activeBrief ? (
                editingTitle ? (
                  <input
                    type="text"
                    value={titleDraft}
                    autoFocus
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={handleRenameBrief}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleRenameBrief();
                    }}
                    aria-label="Edit project title"
                    className="w-48 sm:w-72 rounded-md border border-[var(--color-accent)] bg-white px-2 py-1 text-sm font-semibold text-[var(--color-ink)] focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(activeBrief.title);
                      setEditingTitle(true);
                    }}
                    title="Click to rename project"
                    className="truncate rounded-md px-1.5 py-0.5 text-left font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-ivory-muted)]"
                  >
                    {activeBrief.title}
                  </button>
                )
              ) : (
                <h1 className="truncate font-semibold font-[var(--font-sans)] text-[var(--color-ink)]">
                  {view === 'dashboard'
                    ? 'Projects'
                    : view === 'trash'
                      ? 'Trash'
                      : view === 'trust-lab'
                        ? 'AI Trust Lab'
                        : 'New Analysis'}
                </h1>
              )}
            </div>

            {view === 'workspace' && activeBrief && saveState !== 'idle' && (
              <span
                className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-500 whitespace-nowrap shrink-0"
                aria-live="polite"
              >
                {saveState === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--color-accent)]" />
                    Saving…
                  </>
                ) : (
                  <>
                    <Check className="h-3 w-3 text-[var(--color-confirmed)]" />
                    Saved
                  </>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {view === 'workspace' && activeBrief && (
              <>
                <span className="hidden lg:inline-flex items-center text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                  {activeBrief.analysisMode === 'sample-demo'
                    ? 'Sample demo'
                    : activeBrief.analysisMode === 'rule-based-fallback'
                      ? 'Rule-based fallback'
                      : 'Gemini verified'}
                </span>

                <div className="relative" ref={moreMenuRef}>
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((v) => !v)}
                    aria-label="More options"
                    aria-expanded={moreMenuOpen}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--color-hairline)] bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[var(--color-navy)]"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>

                  {moreMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[var(--color-hairline)] bg-white p-1.5 shadow-lg z-40"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setDemoMode(true);
                          setMoreMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Play className="h-3.5 w-3.5 text-slate-500" />
                        Guided demo tour
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleCopyBriefMarkdown}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
                        Copy brief (.md)
                      </button>
                      <div className="my-1 border-t border-[var(--color-hairline)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMoveToTrash(activeBrief.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--color-missing)] hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Move to Trash
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Notifications Bell */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next) fetchNotifications().catch(() => {});
                }}
                aria-label="Client notifications"
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--color-hairline)] bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[var(--color-navy)]"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-missing)] px-1 font-[var(--font-mono)] text-[9px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-xl border border-[var(--color-hairline-strong)] bg-white shadow-xl z-40 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">
                      Client activity
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllNotificationsRead}
                        className="text-[11px] font-medium text-[var(--color-accent)] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[var(--color-hairline)]">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-[var(--color-ink-subtle)]">
                        No client portal activity yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            openBrief(n.briefId);
                          }}
                          className={`block w-full px-3.5 py-2.5 text-left text-xs hover:bg-[var(--color-ivory)] ${
                            n.read ? 'opacity-75' : 'bg-[var(--color-accent-soft)]/35'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--color-ink)] truncate">
                              {n.briefTitle}
                            </span>
                            <span className="font-[var(--font-mono)] text-[10px] text-[var(--color-ink-subtle)] shrink-0">
                              {formatRelativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] line-clamp-2">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setSubmitError(null);
                setView('new');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New Analysis
            </button>
          </div>
        </header>

        {view === 'dashboard' ? (
          <div className="flex-1 overflow-y-auto">
            <DashboardView
              mode="all"
              authToken={authToken}
              briefs={activeSummaries}
              totals={totals}
              onSelectBrief={openBrief}
              onDeleteBrief={handleMoveToTrash}
              onNewRequest={() => {
                setSubmitError(null);
                setView('new');
              }}
              onTryDemo={handleTryDemo}
              onLaunchScopeGuardDemo={handleLaunchScopeGuardDemo}
              onLaunchHackathonDemo={handleLaunchHackathonDemo}
             onResetDemoData={currentUser?.role === 'admin' ? handleResetDemoData : undefined}
            />
          </div>
        ) : view === 'trash' ? (
          <div className="flex-1 overflow-y-auto">
            <DashboardView
              mode="trash"
              briefs={trashedSummaries}
              totals={totals}
              onSelectBrief={openBrief}
              onDeleteBrief={handleMoveToTrash}
              onRestoreBrief={handleRestoreBrief}
              onPermanentDeleteBrief={handlePermanentDeleteBrief}
              onNewRequest={() => {
                setSubmitError(null);
                setView('new');
              }}
              onTryDemo={handleTryDemo}
            />
          </div>
        ) : view === 'trust-lab' ? (
          <div className="flex-1 overflow-y-auto bg-[var(--color-ivory)]">
            <Suspense
              fallback={
                <div className="flex items-center justify-center p-12 text-xs text-[var(--color-ink-muted)]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-accent)]" />
                  Loading AI Trust Lab…
                </div>
              }
            >
              <TrustLabView />
            </Suspense>
          </div>
        ) : view === 'new' ? (
  <Suspense
    fallback={
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--color-accent)]" />
        <span className="ml-3 text-sm text-slate-500">Loading request editor…</span>
      </div>
    }
  >
    <div className="flex-1 overflow-y-auto">
      <NewRequestView
        isSubmitting={isSubmitting}
        error={submitError}
        onSubmit={handleCreateBrief}
        onTryDemo={handleTryDemo}
        onClearError={() => setSubmitError(null)}
      />
    </div>
  </Suspense>
        ) : loadingBrief ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="w-full max-w-md space-y-3">
              <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
              <div className="h-24 w-full animate-pulse rounded-lg bg-slate-200/70" />
              <div className="h-16 w-full animate-pulse rounded-lg bg-slate-200/70" />
            </div>
          </div>
        ) : activeBrief ? (
  <Suspense
    fallback={
      <div className="flex flex-1 items-center justify-center p-8">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--color-accent)]" />
        <span className="ml-3 text-sm text-slate-500">Loading brief workspace…</span>
      </div>
    }
  >
    <BriefWorkspace
            brief={activeBrief}
            authToken={authToken}
            initialMode={workspaceInitialMode}
            isMergingReply={isMergingReply}
            isAnalyzingScope={isAnalyzingScope}
            replyError={replyError}
            scopeError={scopeError}
            demoMode={demoMode}
            onExitDemo={() => setDemoMode(false)}
            onSaveItemEdit={handleSaveItemEdit}
            onAddItem={handleAddItem}
            onRemoveItem={handleRemoveItem}
            onSaveDeliverables={handleSaveDeliverables}
            onSaveBriefSections={handleSaveBriefSections}
            onSaveVersion={handleSaveVersion}
            onRestoreVersion={handleRestoreVersion}
            onRecordExport={handleRecordExport}
            onBriefUpdated={(next) => setActiveBrief(next)}
            onUpdateQuestion={handleUpdateQuestion}
            onMergeReply={handleMergeReply}
            onAnalyzeScopeChange={handleAnalyzeScopeChange}
            onUpdateScopeChange={handleUpdateScopeChange}
            onUpdateApproval={handleUpdateApproval}
            onSubmitClientReview={handleSubmitClientReview}
            onCreateReviewLink={handleCreateReviewLink}
            onRevokeReviewLink={handleRevokeReviewLink}
            onRegenerateReviewLink={handleRegenerateReviewLink}
            onRespondToClientFeedback={handleRespondToClientFeedback}
            onClearReplyError={() => setReplyError(null)}
            onClearScopeError={() => setScopeError(null)}
            onNotify={notify}
          />
          </Suspense>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <DashboardView
              mode="all"
              authToken={authToken}
              briefs={activeSummaries}
              totals={totals}
              onSelectBrief={openBrief}
              onDeleteBrief={handleMoveToTrash}
              onNewRequest={() => setView('new')}
              onTryDemo={handleTryDemo}
            />
          </div>
        )}
      </main>

      <RulesOverviewModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        authToken={authToken}
        currentUser={currentUser}
        onUserUpdated={(updated) => setCurrentUser(updated)}
        onBackupRestored={() => {
          fetchSummaries().catch(() => {});
          notify('Backup restored.');
        }}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(token, user) => {
          setAuthToken(token);
          setCurrentUser(user);
          notify(`Signed in as ${user.name}.`);
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 right-4 z-50 rounded-lg bg-[var(--color-navy)] px-4 py-2.5 text-xs font-medium text-white shadow-lg lg:bottom-5 lg:right-5 no-print"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
