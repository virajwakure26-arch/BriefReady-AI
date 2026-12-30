import {
  FileText,
  FlaskConical,
  FolderOpen,
  Globe,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Settings,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { BriefSummary, SafeUserProfile } from '../../shared/types.js';
import { formatRelativeTime } from '../utils/safety.js';
import { BrandMark, CompactClarityBar } from './ui/DesignPrimitives.js';

export type AppView = 'landing' | 'dashboard' | 'trash' | 'workspace' | 'new' | 'trust-lab';

interface SidebarProps {
  briefs: BriefSummary[];
  trashedCount: number;
  activeBriefId: string | null;
  view: AppView;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onGoLanding: () => void;
  onGoDashboard: () => void;
  onGoTrash: () => void;
  onGoTrustLab?: () => void;
  onSelectBrief: (id: string) => void;
  onNewRequest: () => void;
  onOpenDemo: () => void;
  onDeleteBrief: (id: string) => void;
  onOpenRules: () => void;
  currentUser?: SafeUserProfile | null;
  onOpenAuth?: () => void;
  onLogout?: () => void;
}

export function Sidebar({
  briefs,
  trashedCount,
  activeBriefId,
  view,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onGoLanding,
  onGoDashboard,
  onGoTrash,
  onGoTrustLab,
  onSelectBrief,
  onNewRequest,
  onOpenDemo,
  onDeleteBrief,
  onOpenRules,
  currentUser,
  onOpenAuth,
  onLogout,
}: SidebarProps) {
  const renderRailContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-[var(--color-ivory-bright)] border-r border-[var(--color-hairline)]">
      {/* Brand mark */}
      <div
        className={`flex h-14 items-center border-b border-[var(--color-hairline)] shrink-0 ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onGoLanding();
            onCloseMobile();
          }}
          title="BriefReady Home"
          aria-label="BriefReady home"
          className="flex items-center gap-2.5 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        >
          <BrandMark />
          {!isCompact && (
            <span className="font-[var(--font-display)] text-[17px] font-semibold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0">
              BriefReady
            </span>
          )}
        </button>

        {!isCompact && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Compact rail"
              aria-label="Collapse to compact rail"
              className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--color-ink-subtle)] hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Primary compact controls */}
      <div className={`space-y-2 border-b border-[var(--color-hairline)] shrink-0 ${isCompact ? 'p-2' : 'p-3'}`}>
        {isCompact && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand saved briefs"
            aria-label="Expand navigation rail"
            className="hidden lg:flex mx-auto h-9 w-9 items-center justify-center rounded-md text-[var(--color-ink-subtle)] transition-colors hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onNewRequest();
            onCloseMobile();
          }}
          title="New Analysis"
          aria-label="New Analysis"
          className={`flex items-center justify-center gap-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            isCompact ? 'mx-auto h-9 w-9 p-0' : 'w-full px-3.5 py-2.5'
          } ${
            view === 'new'
              ? 'bg-[var(--color-accent)] text-white'
              : 'bg-[var(--color-ink)] text-[var(--color-ivory-bright)] hover:bg-[var(--color-accent)]'
          }`}
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!isCompact && 'New Analysis'}
        </button>

        <nav aria-label="Workspace navigation" className="space-y-0.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onGoDashboard();
              onCloseMobile();
            }}
            title="Projects"
            aria-label="Projects"
            className={`flex w-full items-center rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
              isCompact ? 'justify-center h-9 px-0' : 'gap-2.5 px-2.5 py-2'
            } ${
              view === 'dashboard'
                ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold'
                : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            <FolderOpen className="h-4 w-4 shrink-0" />
            {!isCompact && <span className="flex-1 text-left">Projects</span>}
            {!isCompact && (
              <span className="font-[var(--font-mono)] text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
                {briefs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenDemo();
              onCloseMobile();
            }}
            title="Live Demo"
            aria-label="Live Demo"
            className={`flex w-full items-center rounded-md text-[13px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)] whitespace-nowrap ${
              isCompact ? 'justify-center h-9 px-0' : 'gap-2.5 px-2.5 py-2'
            }`}
          >
            <Play className="h-4 w-4 shrink-0" />
            {!isCompact && <span className="flex-1 text-left">Demo</span>}
          </button>

          {onGoTrustLab && (
            <button
              type="button"
              onClick={() => {
                onGoTrustLab();
                onCloseMobile();
              }}
              title="AI Trust Lab"
              aria-label="AI Trust Lab"
              className={`flex w-full items-center rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                isCompact ? 'justify-center h-9 px-0' : 'gap-2.5 px-2.5 py-2'
              } ${
                view === 'trust-lab'
                  ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold'
                  : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <FlaskConical className="h-4 w-4 shrink-0" />
              {!isCompact && <span className="flex-1 text-left">AI Trust Lab</span>}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onGoTrash();
              onCloseMobile();
            }}
            title="Trash"
            aria-label="Trash"
            className={`flex w-full items-center rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
              isCompact ? 'justify-center h-9 px-0' : 'gap-2.5 px-2.5 py-2'
            } ${
              view === 'trash'
                ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold'
                : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            {!isCompact && <span className="flex-1 text-left">Trash</span>}
            {!isCompact && trashedCount > 0 && (
              <span className="font-[var(--font-mono)] text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
                {trashedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onGoLanding();
              onCloseMobile();
            }}
            title="Landing page"
            aria-label="Landing page"
            className={`flex w-full items-center rounded-md text-[13px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)] whitespace-nowrap ${
              isCompact ? 'justify-center h-9 px-0' : 'gap-2.5 px-2.5 py-2'
            }`}
          >
            <Globe className="h-4 w-4 shrink-0" />
            {!isCompact && <span className="flex-1 text-left">Overview</span>}
          </button>
        </nav>
      </div>

      {/* Saved Briefs list */}
      <div className={`flex-1 overflow-y-auto ${isCompact ? 'px-1.5 py-3' : 'px-2.5 py-3'}`}>
        {!isCompact && (
          <div className="px-2 pb-2 font-[var(--font-mono)] text-[10px] font-medium uppercase tracking-wider text-[var(--color-ink-subtle)]">
            Saved briefs
          </div>
        )}

        {briefs.length === 0 ? (
          !isCompact && (
            <div className="px-3 py-6 text-center text-xs leading-relaxed text-[var(--color-ink-subtle)]">
              No saved briefs yet. Paste a client request to start mapping clarity.
            </div>
          )
        ) : (
          <ul className="space-y-1">
            {briefs.map((brief) => {
              const isActive = view === 'workspace' && brief.id === activeBriefId;
              if (isCompact) {
                return (
                  <li key={brief.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBrief(brief.id);
                        onCloseMobile();
                      }}
                      title={brief.title}
                      aria-label={brief.title}
                      className={`mx-auto flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
                        isActive
                          ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
                          : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      <FileText className="h-4 w-4" />
                    </button>
                  </li>
                );
              }

              return (
                <li key={brief.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectBrief(brief.id);
                      onCloseMobile();
                    }}
                    className={`w-full rounded-md px-2.5 py-2.5 pr-9 text-left transition-colors ${
                      isActive
                        ? 'bg-[var(--color-ivory-muted)] text-[var(--color-ink)]'
                        : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-ivory)]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <FileText
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-subtle)]'
                        }`}
                      />
                      <span className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
                        {brief.title}
                      </span>
                    </div>
                    <div className="mt-2 pl-5.5">
                      <CompactClarityBar
                        confirmed={brief.confirmedCount}
                        unclear={brief.unclearCount}
                        missing={brief.missingCount}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 pl-5.5 text-[11px] text-[var(--color-ink-subtle)] tabular-nums">
                      <span className="text-[var(--color-confirmed)] font-medium">{brief.confirmedCount} ok</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--color-unclear)] font-medium">{brief.unclearCount} unclear</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(brief.updatedAt)}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteBrief(brief.id);
                    }}
                    title="Move to trash"
                    aria-label={`Move ${brief.title} to trash`}
                    className="absolute right-1.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--color-ink-subtle)] opacity-0 transition-opacity hover:bg-[var(--color-missing-bg)] hover:text-[var(--color-missing)] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Settings, Account & Rules */}
      <div className={`border-t border-[var(--color-hairline)] shrink-0 space-y-1 ${isCompact ? 'p-2' : 'p-3'}`}>
        {onOpenAuth && !currentUser && (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            title="Sign in (optional)"
            aria-label="Sign in"
            className={`flex w-full items-center rounded-md text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)] whitespace-nowrap ${
              isCompact ? 'justify-center h-9 px-0' : 'gap-2 px-2.5 py-2'
            }`}
          >
            <User className="h-4 w-4 shrink-0" />
            {!isCompact && 'Sign in (optional)'}
          </button>
        )}
        {currentUser && (
          <div
            className={`flex items-center rounded-md text-xs text-[var(--color-ink)] ${
              isCompact ? 'justify-center h-9 px-0' : 'justify-between gap-2 px-2.5 py-1.5 bg-[var(--color-ivory)]'
            }`}
          >
            {!isCompact && (
              <span className="truncate font-medium" title={currentUser.email}>
                {currentUser.name}
              </span>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onCloseMobile();
                }}
                title="Sign out"
                aria-label="Sign out"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--color-ink-subtle)] hover:text-[var(--color-missing)] shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            onOpenRules();
            onCloseMobile();
          }}
          title="Verification rules & settings"
          aria-label="Verification rules and settings"
          className={`flex w-full items-center rounded-md text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-ivory-muted)] hover:text-[var(--color-ink)] whitespace-nowrap ${
            isCompact ? 'justify-center h-9 px-0' : 'gap-2 px-2.5 py-2'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          {!isCompact && 'Rules & Settings'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-full transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {renderRailContent(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-stone-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[272px] max-w-[85vw]">
            {renderRailContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}
