export type BriefLabel = 'confirmed' | 'unclear' | 'missing';

export type MessageSource = 'initial' | 'reply';

export type AnalysisMode = 'gemini' | 'rule-based-fallback' | 'sample-demo';

export interface SourceMessage {
  id: string;
  role: MessageSource;
  text: string;
  createdAt: string;
  label: string;
}

export interface ContradictionPair {
  quoteA: string;
  sourceMessageIdA: string;
  quoteB: string;
  sourceMessageIdB: string;
  explanation: string;
  resolved?: boolean;
  resolutionNote?: string | null;
}

export type EvidenceStatus = 'CONFIRMED' | 'UNCLEAR' | 'MISSING' | 'CONFLICT';

export interface EvidenceSnapshot {
  value: string;
  label: BriefLabel;
  evidenceStatus: EvidenceStatus;
  sourceQuote: string | null;
  sourceMessageId: string | null;
  recordedAt: string;
}

export interface BriefItem {
  id: string;
  categoryKey: string;
  category: string;
  value: string;
  label: BriefLabel;
  sourceQuote: string | null;
  sourceMessageId: string | null;
  quoteVerified: boolean;
  downgradeReason: string | null;
  vagueTerms: string[];
  question: string | null;
  clientAnswer: string | null;
  contradiction: ContradictionPair | null;
  editedByUser: boolean;
  isChecklistGap: boolean;
  priority: number; // 1 = highest
  aiSuggested?: boolean;
  confidenceExplanation?: string | null;
  // Phase 2 Advanced Evidence Verification fields
  title?: string;
  description?: string;
  originalClientMessage?: string | null;
  evidenceStatus?: EvidenceStatus;
  verificationExplanation?: string | null;
  matchType?: 'exact' | 'case_insensitive' | 'normalized' | 'none';
  confidenceScore?: number; // calibrated deterministic rule score (0..1)
  missingInformation?: string | null;
  relatedContradictions?: string[];
  previousEvidence?: EvidenceSnapshot[];
}

export interface BriefQuestion {
  id: string;
  relatedItemId: string;
  category: string;
  text: string;
  priority: number; // 1 = highest
  answered: boolean;
}

export interface VersionChange {
  itemId: string;
  category: string;
  previousLabel: BriefLabel;
  newLabel: BriefLabel;
  previousValue: string;
  newValue: string;
  newQuote: string | null;
  changeType: 'newly_confirmed' | 'upgraded' | 'downgraded' | 'updated' | 'contradiction' | 'added';
}

export interface RuleTraceEntry {
  id: string;
  rule: 'quote_verified' | 'quote_downgraded' | 'vague_word' | 'gap_checklist' | 'contradiction' | 'user_edit' | 'resolved_conflict';
  category: string;
  summary: string;
  detail: string;
}

export type ActorRole = 'developer' | 'client' | 'ai_system' | 'verification_system';

export interface BriefVersion {
  versionId?: string;
  versionNumber: number;
  projectId?: string;
  createdAt: string;
  trigger:
    | 'initial'
    | 'reply'
    | 'edit'
    | 'scope_change'
    | 'client_approval'
    | 'auto_item_change'
    | 'auto_feedback'
    | 'auto_clarification'
    | 'auto_baseline'
    | 'restore';
  actor?: string;
  actorRole?: ActorRole;
  previousVersionId?: string | null;
  previousVersionNumber?: number | null;
  restoredFromVersionNumber?: number | null;
  contentHash?: string;
  replyMessageId?: string;
  replyText?: string;
  changes: VersionChange[];
  stillUnclearCategories?: string[];
  summary: string;
  itemsSnapshot?: BriefItem[];
  deliverablesSnapshot?: DeliverableItem[];
  sectionsSnapshot?: Partial<EditableBriefSections>;
  approvalStatusSnapshot?: ApprovalStatus;
  approvedVersionSnapshot?: number | null;
}

export interface EditableBriefSections {
  projectOverview: string;
  confirmedScope: string;
  pagesAndFeatures: string;
  designRequirements: string;
  contentAndAssets: string;
  timeline: string;
  clientResponsibilities: string;
  deliverables: string;
  definitionOfDone: string;
  openQuestions: string;
  toBeConfirmed: string;
}

export interface DeliverableItem {
  id: string;
  name: string;
  description: string;
  sourceItemId: string | null;
  sourceCategory: string;
  completed: boolean;
  clientDependency: string;
  notes: string;
  isUnresolved: boolean;
  isManual?: boolean;
}

export type ApprovalStatus = 'draft' | 'ready_for_review' | 'changes_requested' | 'approved';

export type ScopeClassification =
  | 'in_scope'
  | 'out_of_scope'
  | 'needs_clarification'
  | 'possible_conflict';

export type ChangeDecision =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'clarification_requested'
  | 'alternative_proposed';

export type ClientApprovalStatus = 'pending' | 'approved' | 'rejected' | 'needs_discussion';

export type ClientReviewStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'clarification_requested'
  | 'change_suggested';

export interface ReviewLinkRecord {
  id: string;
  tokenHash: string;
  tokenPreview: string; // e.g. last 6 chars for developer identification only
  label: string;
  clientName: string;
  clientEmail: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  usedForApprovalAt: string | null;
}

export interface VerifiedClientApproval {
  id: string;
  briefId?: string;
  clientName: string;
  clientEmail: string;
  note: string;
  versionNumber: number;
  versionId?: string;
  reviewLinkId: string;
  reviewTokenPreview?: string;
  unresolvedCountAtApproval?: number;
  verifiedByToken: true;
  approvalStatus?: 'approved';
  approvedAt: string;
}

export interface DeveloperNotification {
  id: string;
  briefId: string;
  briefTitle: string;
  type:
    | 'link_opened'
    | 'client_feedback'
    | 'clarification_requested'
    | 'change_suggested'
    | 'client_approval'
    | 'client_change_request'
    | 'scope_conflict'
    | 'scope_change_proposed'
    | 'scope_change_rejected'
    | 'scope_change_approved'
    | 'scope_change_clarification_reply';
  actorName: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export type UserRole = 'developer' | 'admin';

export interface SafeUserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface AdminOverviewMetrics {
  uptimeSeconds: number;
  nodeVersion: string;
  aiConfigured: boolean;
  storage: {
    healthy: boolean;
    briefsCount: number;
    usersCount: number;
    notificationsCount: number;
    exportsCount: number;
  };
  requests: {
    total: number;
    errors4xx: number;
    errors5xx: number;
    avgLatencyMs: number;
    activeSessions: number;
  };
  recentAuditCount: number;
  adminSetupRequired: boolean;
}

export interface TrustLabTestCase {
  id: string;
  testNumber?: number;
  name: string;
  category: string;
  inputMessage: string;
  expectedResult: string;
  actualResult: string;
  passed: boolean;
  explanation: string;
  evidenceVerification: string;
  sourceQuotes?: string[];
  statusesObserved?: EvidenceStatus[];
  verificationFailures?: number;
  unsupportedClaimDetections?: number;
  contradictionDetections?: number;
  durationMs?: number;
}

export interface TrustLabReport {
  executedAt: string;
  engine: 'deterministic-verifier';
  totalTests: number;
  passedCount: number;
  failedCount: number;
  verificationFailures?: number;
  unsupportedClaimDetections?: number;
  contradictionDetections?: number;
  cases: TrustLabTestCase[];
}

export interface ChangeImpactAnalysis {
  newFunctionality: string;
  affectedDeliverables: string[];
  newDeliverables: string[];
  technicalDependencies: string[];
  designImplications: string[]; // UI/UX impact
  testingImplications: string[];
  clientResponsibilities: string[];
  // Phase 3 extended impact fields
  potentialRisks?: string[];
  backendImpact?: string[];
  databaseImpact?: string[];
  // Strictly null until explicitly entered by the developer — never invented
  developmentEffort?: string | null;
  estimatedHours: string | null;
  estimatedCost: string | null;
  timelineAdjustment: string | null;
  notes: string;
  requiredApprovals: string;
  reviewedByUser: boolean;
  reviewedAt: string | null;
  estimateApprovedByDeveloper?: boolean;
  estimateApprovedAt?: string | null;
}

export interface ClarificationExchange {
  id: string;
  authorRole: 'developer' | 'client';
  authorName: string;
  text: string;
  createdAt: string;
}

export interface ScopeChangeRequest {
  id: string;
  batchId: string;
  incomingMessageId: string;
  incomingMessageText: string;
  requestedFeature: string;
  sourceQuote: string;
  quoteVerified: boolean;
  classification: ScopeClassification;
  relatedApprovedItemId: string | null;
  relatedApprovedCategory: string | null;
  relatedApprovedValue?: string | null;
  relatedApprovedQuote: string | null;
  baselineVersionNumber?: number | null;
  baselineVersionId?: string | null;
  differenceSummary?: string | null;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
  uncertaintyNote: string | null;
  suggestedAction: string;
  clarificationQuestion: string | null;
  clarificationResponse?: string | null;
  clarificationRespondedAt?: string | null;
  clarificationHistory?: ClarificationExchange[];
  impact: ChangeImpactAnalysis;
  decision: ChangeDecision;
  decisionNote: string | null;
  decidedBy?: string | null;
  alternativeProposal: string | null;
  proposalStatus?: 'draft' | 'awaiting_client_approval' | 'approved_into_baseline' | 'rejected' | 'clarification_pending';
  proposedVersionNumber?: number | null;
  clientApprovalStatus: ClientApprovalStatus;
  clientDecisionBy?: string | null;
  clientDecisionEmail?: string | null;
  clientDecisionAt?: string | null;
  clientDecisionNote?: string | null;
  clientVerifiedByToken?: boolean;
  decidedAt: string | null;
  acceptedVersionNumber: number | null;
  createdAt: string;
}

export interface ApprovedSnapshot {
  versionNumber: number;
  versionId?: string;
  approvedAt: string;
  approvedBy?: string;
  approvedByRole?: 'client' | 'developer' | 'both';
  label: string;
  timeline?: string | null;
  budget?: string | null;
  immutable?: boolean;
  items: BriefItem[];
  deliverables: DeliverableItem[];
  sections: EditableBriefSections;
  changeRequestId?: string;
}

export type FeedbackResolution = 'pending' | 'accepted' | 'rejected' | 'responded';

export interface FeedbackComment {
  id: string;
  authorRole: 'client' | 'developer';
  authorName: string;
  text: string;
  createdAt: string;
}

export interface ClientRequirementReview {
  targetId: string;
  targetType: 'item' | 'deliverable' | 'change';
  status: ClientReviewStatus;
  comment: string;
  reason?: string;
  suggestedWording?: string;
  clientName?: string;
  developerResolution?: FeedbackResolution;
  developerResponse?: string;
  developerResolvedAt?: string | null;
  comments?: FeedbackComment[];
  updatedAt: string;
}

export type ScopeTimelineStage =
  | 'initial_request'
  | 'brief_created'
  | 'client_clarification'
  | 'scope_approved'
  | 'change_requested'
  | 'scope_analyzed'
  | 'impact_reviewed'
  | 'change_proposed'
  | 'change_approved'
  | 'change_rejected'
  | 'change_clarification'
  | 'alternative_proposed'
  | 'client_change_approved'
  | 'client_change_rejected'
  | 'baseline_updated'
  | 'client_review'
  | 'requirement_change'
  | 'version_restored'
  | 'document_exported';

export type AuditEventType =
  | 'project_created'
  | 'message_received'
  | 'ai_extraction_completed'
  | 'evidence_verified'
  | 'requirement_added'
  | 'requirement_modified'
  | 'requirement_removed'
  | 'requirement_status_changed'
  | 'clarification_resolved'
  | 'review_link_generated'
  | 'review_link_opened'
  | 'client_feedback_submitted'
  | 'developer_responded'
  | 'client_brief_approved'
  | 'scope_change_requested'
  | 'scope_change_accepted'
  | 'scope_change_rejected'
  | 'brief_version_created'
  | 'version_restored'
  | 'document_exported';

export interface ScopeTimelineEvent {
  id: string;
  projectId?: string;
  eventType?: AuditEventType;
  stage: ScopeTimelineStage;
  title: string;
  description?: string;
  timestamp: string;
  source: string;
  requirementAffected: string;
  requirementId?: string | null;
  beforeText: string | null;
  afterText: string | null;
  approvalStatus: string;
  versionNumber?: number;
  versionId?: string | null;
  changeRequestId?: string | null;
  actor?: string;
  actorRole?: ActorRole;
  actorVerified?: boolean;
  immutable?: boolean;
  dedupKey?: string;
}

export interface VersionComparisonRequirementDiff {
  key: string;
  category: string;
  changeType: 'added' | 'removed' | 'modified' | 'unchanged';
  before: BriefItem | null;
  after: BriefItem | null;
  valueChanged: boolean;
  quoteChanged: boolean;
  statusChanged: boolean;
}

export interface VersionComparisonDeliverableDiff {
  name: string;
  changeType: 'added' | 'removed' | 'modified' | 'unchanged';
  before: DeliverableItem | null;
  after: DeliverableItem | null;
}

export interface VersionComparisonResult {
  projectId: string;
  versionA: {
    versionNumber: number;
    versionId: string;
    createdAt: string;
    actor: string;
    actorRole: ActorRole;
    summary: string;
  };
  versionB: {
    versionNumber: number;
    versionId: string;
    createdAt: string;
    actor: string;
    actorRole: ActorRole;
    summary: string;
  };
  summaryCounts: {
    added: number;
    removed: number;
    modified: number;
    unchanged: number;
    deliverablesChanged: number;
    totalChanges: number;
  };
  added: VersionComparisonRequirementDiff[];
  removed: VersionComparisonRequirementDiff[];
  modified: VersionComparisonRequirementDiff[];
  unchanged: VersionComparisonRequirementDiff[];
  deliverables: {
    added: VersionComparisonDeliverableDiff[];
    removed: VersionComparisonDeliverableDiff[];
    modified: VersionComparisonDeliverableDiff[];
    unchanged: VersionComparisonDeliverableDiff[];
  };
  timelineDiff: {
    changed: boolean;
    before: string | null;
    after: string | null;
  };
  budgetDiff: {
    changed: boolean;
    before: string | null;
    after: string | null;
  };
}

export interface ProjectActivitySummary {
  projectId: string;
  projectTitle: string;
  totalProjectEvents: number;
  totalBriefVersions: number;
  totalRequirementChanges: number;
  totalClientInteractions: number;
  totalScopeChanges: number;
  latestProjectActivity: string;
  currentApprovedBaselineVersion: number | null;
}

export interface RawScopeChangeCandidate {
  requestedFeature: string;
  sourceQuote: string;
  proposedClassification: ScopeClassification;
  relatedApprovedCategory?: string | null;
  relatedApprovedQuote?: string | null;
  reason: string;
  confidence?: 'high' | 'medium' | 'low';
  uncertaintyNote?: string | null;
  suggestedAction: string;
  clarificationQuestion?: string | null;
  impactHints?: {
    newFunctionality?: string;
    affectedDeliverables?: string[];
    newDeliverables?: string[];
    technicalDependencies?: string[];
    designImplications?: string[];
    testingImplications?: string[];
    clientResponsibilities?: string[];
  };
}

export interface ScopeChangeAnalysisPayload {
  summary: string;
  changes: RawScopeChangeCandidate[];
}

export interface BriefRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  trashedAt?: string | null;
  isSample?: boolean;
  analysisMode: AnalysisMode;
  messages: SourceMessage[];
  items: BriefItem[];
  questions: BriefQuestion[];
  deliverables?: DeliverableItem[];
  versions: BriefVersion[];
  ruleTrace: RuleTraceEntry[];
  briefSections?: Partial<EditableBriefSections>;
  modelUsed: string;
  // Scope Guard & Client Alignment extensions (optional for legacy compatibility)
  approvalStatus?: ApprovalStatus;
  approvedVersionNumber?: number | null;
  approvedHistory?: ApprovedSnapshot[];
  changeRequests?: ScopeChangeRequest[];
  clientReviews?: Record<string, ClientRequirementReview>;
  scopeEvents?: ScopeTimelineEvent[];
  // Real Client Collaboration Portal & Ownership extensions
  ownerId?: string | null;
  reviewLinks?: ReviewLinkRecord[];
  verifiedApprovals?: VerifiedClientApproval[];
  lastClientFeedbackAt?: string | null;
}

export interface BriefSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  trashedAt?: string | null;
  isSample?: boolean;
  analysisMode: AnalysisMode;
  totalItems: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  conflictCount: number;
  replyCount: number;
  approvalStatus?: ApprovalStatus;
  pendingChangeCount?: number;
  activeReviewLinkCount?: number;
  reviewLinkStatus?: 'none' | 'active' | 'expired' | 'revoked';
  hasVerifiedClientApproval?: boolean;
  verifiedApprovalVersion?: number | null;
  clientConfirmedCount?: number;
  clientClarificationCount?: number;
  clientSuggestedChangeCount?: number;
  pendingClientFeedbackCount?: number;
  lastClientFeedbackAt?: string | null;
  totalVersions?: number;
  totalAuditEvents?: number;
  approvedBaselineVersion?: number | null;
}

export interface RawExtractedItem {
  categoryKey: string;
  category: string;
  value: string;
  proposedLabel: BriefLabel;
  sourceQuote: string;
  vagueTerms?: string[];
  question?: string;
  contradictionQuoteA?: string;
  contradictionQuoteB?: string;
  contradictionExplanation?: string;
}

export interface ExtractionPayload {
  title: string;
  items: RawExtractedItem[];
  ignoredPromptInjection?: boolean;
}

export interface ReplyMergePayload {
  updates: RawExtractedItem[];
  summary: string;
}

export interface UpdateItemRequest {
  value?: string;
  label?: BriefLabel;
  sourceQuote?: string | null;
  question?: string | null;
  clientAnswer?: string | null;
  resolutionNote?: string | null;
  resolveContradiction?: boolean;
}

export interface UpdateQuestionRequest {
  answered?: boolean;
  text?: string;
}

export interface GapTopicDefinition {
  key: string;
  category: string;
  priority: number;
  defaultQuestion: string;
  description: string;
  optional?: boolean;
}

// ------------------------------------------------------------------
// Phase 5: Professional PDF Export, Reports & Client Documentation
// ------------------------------------------------------------------

export type ExportDocumentType =
  | 'complete_brief'
  | 'requirements_only'
  | 'approval_report'
  | 'scope_change_report'
  | 'evidence_verification_report'
  | 'ai_trust_report';

export type ExportFormat = 'pdf' | 'markdown' | 'json' | 'html';

export type ExportSectionKey =
  | 'overview'
  | 'requirements'
  | 'evidence'
  | 'planning'
  | 'clarifications'
  | 'approval'
  | 'scope_changes'
  | 'ai_trust';

export interface ExportCoverOverrides {
  clientName?: string;
  companyName?: string;
  developerName?: string;
  projectDescription?: string;
  businessObjectives?: string;
  targetAudience?: string;
  projectGoals?: string;
}

export interface ExportGenerationRequest {
  documentType: ExportDocumentType;
  format: ExportFormat;
  versionNumber?: number;
  sections?: ExportSectionKey[];
  cover?: ExportCoverOverrides;
}

export interface ExportHistoryRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  versionNumber: number;
  versionId: string;
  documentType: ExportDocumentType;
  documentName: string;
  format: ExportFormat;
  sections: ExportSectionKey[];
  exportedBy: string;
  exportedByRole: ActorRole;
  exportedByUserId?: string | null;
  exportedAt: string;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  contentHash: string;
  approvalStatusAtExport: ApprovalStatus;
  approvedVersionAtExport: number | null;
  isHistoricalVersion: boolean;
}

export interface DocumentRequirementEntry {
  id: string;
  categoryKey: string;
  category: string;
  group:
    | 'Functional Requirements'
    | 'Non-Functional Requirements'
    | 'Features & Pages'
    | 'User Roles & Responsibilities'
    | 'Technical Preferences'
    | 'Constraints & Dependencies';
  title: string;
  description: string;
  evidenceStatus: EvidenceStatus;
  quoteVerified: boolean;
  sourceQuote: string | null;
  sourceMessageId: string | null;
  originalClientMessage: string | null;
  verificationExplanation: string | null;
  confidenceScore: number | null;
  vagueTerms: string[];
  missingInformation: string | null;
  contradiction: ContradictionPair | null;
  clientFeedbackStatus: ClientReviewStatus | null;
  clientFeedbackComment: string | null;
  clientSuggestedWording: string | null;
  developerResolution: FeedbackResolution | null;
  developerResponse: string | null;
  isDeveloperEdited: boolean;
  aiSuggested: boolean;
}

export interface DocumentDeliverableEntry {
  id: string;
  name: string;
  description: string;
  completed: boolean;
  isUnresolved: boolean;
  clientDependency: string;
  notes: string;
  isManual: boolean;
}

export interface DocumentClarificationEntry {
  id: string;
  category: string;
  question: string;
  answered: boolean;
  clientResponse: string | null;
  status: 'answered' | 'unresolved';
  sourceQuote: string | null;
}

export interface DocumentScopeChangeEntry {
  id: string;
  requestedFeature: string;
  incomingMessageText: string;
  sourceQuote: string;
  quoteVerified: boolean;
  classification: ScopeClassification;
  classificationLabel: string;
  relatedApprovedCategory: string | null;
  relatedApprovedValue: string | null;
  relatedApprovedQuote: string | null;
  differenceSummary: string;
  affectedDeliverables: string[];
  newDeliverables: string[];
  technicalDependencies: string[];
  developerEstimateApproved: boolean;
  estimatedHours: string | null;
  estimatedCost: string | null;
  timelineAdjustment: string | null;
  developmentEffort: string | null;
  developerDecision: ChangeDecision;
  developerDecisionNote: string | null;
  clientDecision: ClientApprovalStatus;
  clientDecisionBy: string | null;
  clientDecisionAt: string | null;
  clientDecisionNote: string | null;
  finalStatus: string;
  createdAt: string;
  acceptedVersionNumber: number | null;
}

export interface DocumentModel {
  schemaVersion: '1.0';
  documentId: string;
  documentType: ExportDocumentType;
  documentTypeLabel: string;
  documentTitle: string;
  generatedAt: string;
  exportedBy: string;
  projectId: string;
  projectTitle: string;
  versionNumber: number;
  versionId: string;
  versionCreatedAt: string;
  versionSummary: string;
  isHistoricalVersion: boolean;
  latestVersionNumber: number;
  sections: ExportSectionKey[];
  cover: {
    projectName: string;
    clientName: string | null;
    companyName: string | null;
    developerName: string | null;
    createdDate: string;
    versionNumber: number;
    versionId: string;
    approvalStatus: ApprovalStatus;
    approvalStatusLabel: string;
    approvedVersionNumber: number | null;
    isVerifiedClientApproved: boolean;
    documentReference: string;
  };
  overview: {
    description: string;
    businessObjectives: string | null;
    targetAudience: string | null;
    projectGoals: string | null;
    sourceMessageCount: number;
    totalRequirements: number;
    confirmedCount: number;
    unclearCount: number;
    missingCount: number;
    conflictCount: number;
  };
  requirements: DocumentRequirementEntry[];
  requirementGroups: Array<{
    group: DocumentRequirementEntry['group'];
    items: DocumentRequirementEntry[];
  }>;
  evidence: {
    verifiedQuotes: DocumentRequirementEntry[];
    unclearOrUnsupported: DocumentRequirementEntry[];
    contradictions: DocumentRequirementEntry[];
    sourceMessages: SourceMessage[];
  };
  planning: {
    deliverables: DocumentDeliverableEntry[];
    confirmedDeliverablesCount: number;
    unresolvedDeliverablesCount: number;
    budget: { value: string; confirmed: boolean; sourceQuote: string | null } | null;
    timeline: { value: string; confirmed: boolean; sourceQuote: string | null } | null;
    dependencies: string[];
    missingInformation: Array<{ category: string; detail: string }>;
  };
  clarifications: {
    items: DocumentClarificationEntry[];
    answeredCount: number;
    unresolvedCount: number;
    clientFeedbackEntries: Array<{
      targetId: string;
      targetLabel: string;
      status: ClientReviewStatus;
      comment: string;
      suggestedWording: string | null;
      clientName: string | null;
      developerResolution: FeedbackResolution | null;
      developerResponse: string | null;
      updatedAt: string;
    }>;
  };
  approval: {
    approvalStatus: ApprovalStatus;
    approvalStatusLabel: string;
    isVerifiedClientApproved: boolean;
    approvedVersionNumber: number | null;
    approvedVersionId: string | null;
    approvalTimestamp: string | null;
    approvedByName: string | null;
    approvedByEmail: string | null;
    approvalNote: string | null;
    approvedRequirementsCount: number;
    unresolvedAtApprovalCount: number;
    reapprovalRequired: boolean;
    distinctionNotice: string;
  };
  scopeChanges: {
    hasApprovedBaseline: boolean;
    baselineVersionNumber: number | null;
    baselineVersionId: string | null;
    baselineApprovedAt: string | null;
    baselineScopeSummary: string[];
    entries: DocumentScopeChangeEntry[];
    counts: {
      total: number;
      inScope: number;
      outOfScope: number;
      needsClarification: number;
      possibleConflict: number;
    };
  };
  aiTrustReport: TrustLabReport | null;
  links: Array<{ label: string; url: string }>;
  warnings: string[];
}

