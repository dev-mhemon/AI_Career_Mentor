/**
 * English (`en`) slice: phase3-roadmap
 */

export const enRoadmap = {
  roadmap: {
    serverError: {
      title: 'Service Temporarily Unavailable',
      hubMessage:
        'We could not load your roadmaps right now. Please try again in a moment.',
      detailMessage:
        'We could not load this roadmap right now. Please try again in a moment.',
      draftMessage:
        'We could not load this roadmap draft right now. Please try again in a moment.',
    },
    common: {
      tryAgain: 'Try Again',
      dismiss: 'Dismiss',
      loadingMore: 'Loading more...',
      backToRoadmaps: 'Back to Roadmaps',
      viewRoadmap: 'View Roadmap',
      breadcrumbAria: 'Breadcrumb',
      roadmapsBreadcrumb: 'Roadmaps',
      focusedRoadmap: 'Focused Roadmap',
      createDailyPlan: 'Create Daily Plan',
      openToday: 'Open Today',
      focusUpdatedTitle: 'Focus Roadmap updated',
      archivedToastTitle: 'Roadmap archived',
      archivedToastMessage:
        'All learning progress, shared skill evidence, and daily plans are preserved.',
      archivedToastReassignedMessage:
        'All learning progress, shared skill evidence, and daily plans are preserved. Focus automatically reassigned to another active locked roadmap.',
      archiveRoadmap: 'Archive Roadmap',
      archiveModalTitle: 'Archive "{roleName}"?',
      archiveModalTitleFallback: 'Archive Roadmap?',
      archiveDraftDescription:
        'Archiving this draft roadmap also discontinues its linked career goal. Archiving preserves all learning progress, shared skill evidence, and daily plans.',
      requestChange: 'Request Change',
      changeCareerLevel: 'Change Career Level',
      careerLevelOutline: 'Career Level Outline',
      currentSituation: 'Current Situation',
      targetInterpretation: 'Target Interpretation',
      expectedCareerImpact: 'Expected Career Impact',
      versionShort: 'v{version}',
      baseVersionBadge: 'Base v{version}',
      phaseLabel: 'Phase {phaseNo}',
      phaseHeading: 'Phase {phaseNo}: {title}',
      topicCountSingular: '{count} topic',
      topicCountPlural: '{count} topics',
      milestonePrefix: 'Milestone: {title}',
      hoursShort: '{hours} hrs',
      depthPrefix: 'Depth: {depth}',
      prerequisitesPrefix: 'Prerequisites: {list}',
    },
    levels: {
      junior: 'Junior',
      mid: 'Mid-Level',
      senior: 'Senior',
      juniorDescription:
        'Core fundamentals, guided production tasks, and clean foundations.',
      midDescription:
        'Independent delivery, reliability patterns, testing, and debugging.',
      seniorDescription:
        'System design trade-offs, scalability, observability, and architecture.',
    },
    statuses: {
      draft: 'Draft',
      locked: 'Locked',
      archived: 'Archived',
    },
    priorities: {
      core: 'Core',
      supporting: 'Supporting',
      optional: 'Optional',
    },
    gaps: {
      existing: 'Existing Skill',
      transferable: 'Transferable',
      refresh: 'Refresh',
      strengthen: 'Strengthen',
      missing: 'New Skill',
    },
    versionOrigins: {
      ai: 'AI Generated',
      user_request: 'User Revision',
      merge: 'Merge Accepted',
      undo: 'Merge Undo',
    },
    versionStates: {
      locked: 'Locked',
      superseded: 'Superseded',
      restored: 'Restored',
      draft: 'Draft',
    },
    mergeOrigins: {
      user_request: 'User Request',
      level_change: 'Career Level Change',
      ai_proposal: 'AI Proposal',
    },
    mergeStatuses: {
      proposed: 'Pending Review',
      accepted: 'Accepted',
      rejected: 'Rejected',
      undone: 'Undone',
      superseded: 'Superseded',
    },
    mergeOps: {
      add_topic: 'Added',
      update_topic: 'Updated',
      reprioritize: 'Reprioritized',
      reclassify: 'Reclassified',
      retire_topic: 'Retired',
    },
    phaseStatuses: {
      draft: 'Draft',
      locked: 'Locked',
      level_outline: 'Outline Only',
      completed: 'Completed',
      in_progress: 'In Progress',
      upcoming: 'Upcoming',
    },
    milestoneStatuses: {
      pending: 'Pending',
      in_progress: 'In Progress',
      completed: 'Completed',
      archived: 'Archived',
    },
    hub: {
      eyebrow: 'Learning Paths',
      title: 'Your Roadmaps',
      subtitle:
        'Review draft roadmaps, switch your active Focus Roadmap, or inspect archived career paths.',
      manageGoalsCta: 'Manage Goals & Profile',
      generationDisabledTitle: 'New roadmap generation is disabled',
      generationDisabledMessage:
        'Your existing locked, draft, and archived roadmaps remain viewable and manageable while generation is turned off.',
      listSectionAria: 'Roadmap filter and list',
      filterTabsAria: 'Filter roadmaps by status',
      filterAll: 'All',
      loadingSr: 'Loading roadmaps...',
      loadErrorTitle: 'Unable to load roadmaps',
      emptyAllTitle: 'No roadmaps yet',
      emptyLockedTitle: 'No locked roadmaps found',
      emptyDraftTitle: 'No draft roadmaps found',
      emptyArchivedTitle: 'No archived roadmaps found',
      emptyAllDescription:
        'Complete your profile and confirm a career goal to generate your first personalized roadmap draft.',
      emptyConfirmedTitle: 'Ready to build your roadmap',
      emptyConfirmedSingleDescription:
        'Your career goal is confirmed. Generate your personalized draft roadmap now.',
      emptyConfirmedMultiDescription:
        'Select one of your confirmed career goals below to generate its personalized draft roadmap.',
      selectGoalGroupAria:
        'Confirmed career goals ready for roadmap generation',
      selectGoalPrompt:
        'Select a confirmed career goal above before starting roadmap generation.',
      loadingGoalsSr: 'Checking your confirmed career goals...',
      goalsLoadErrorTitle: 'Could not check confirmed career goals',
      goalLevelBadge: 'Target: {level}',
      startOnboardingCta: 'Set Up Career Goal',
      emptyFilteredDescription:
        'Switch status tabs to view roadmaps in another stage.',
      viewArchive: 'View Archive',
      reviewDraft: 'Review Draft',
      statusArchived:
        'Archived · Read-only. Progress and skill evidence are preserved.',
      statusDraft: 'Pending review — revise with AI or lock when ready.',
      statusOpenDraft:
        'Current v{currentVersion} · Open Draft v{draftVersion}',
      statusDailyPlanActive: 'Daily Plan active',
      statusNoDailyPlan: 'No Daily Plan created yet',
      staleDraftBadge: 'Stale Draft',
      openMergeProposal: 'Open Merge Proposal',
      readOnlyArchive: 'Read-only archive',
      archiveButton: 'Archive',
      updatingFocus: 'Updating...',
      setAsFocus: 'Set as Focus',
      loadMore: 'Load more roadmaps',
      focusHoursNeededTitle:
        'Focus Roadmap updated — daily learning hours needed',
      focusHoursNeededMessage:
        'Your Focus Roadmap is active. Choose your preferred daily learning hours to create its Daily Plan.',
      focusMissingPlanMessage:
        'This roadmap is now your Focus Roadmap. Create a Daily Plan when you are ready to start daily lessons.',
      focusExistingPlanMessage:
        'This roadmap is now your Focus Roadmap, and its existing Daily Plan remains active.',
      archiveLockedDescription:
        'Archiving this roadmap also discontinues its linked career goal. For topic updates or Career Level changes on the same goal, open the roadmap and use Request Change / Change Career Level (Merge) instead of archiving. Archiving preserves all learning progress, shared skill evidence, and daily plans. If this is your Focus Roadmap, focus will automatically reassign to another active locked roadmap if available.',
    },
    generate: {
      buttonLabel: 'Generate Roadmap Draft',
      primaryOnboardingCta: 'Generate My Roadmap Now',
      startingLoading: 'Starting generation...',
      loadingTitle: 'Generating your roadmap draft',
      pausedTitle: 'Roadmap generation paused',
      pausedMessage:
        'New roadmap generation is currently disabled. Your existing roadmaps, versions, and learning progress remain accessible.',
      missingIdError:
        'Your roadmap was generated, but its identifier was missing. Open Roadmaps to view it.',
      invalidResultError:
        'Your roadmap generation result could not be verified. Open Roadmaps to check your status or try again.',
      jobUnavailableError:
        'This roadmap generation task is no longer available or cannot be verified. Your confirmed career goal is preserved.',
      completeProfileLink: 'Complete Profile',
      missingProfileFieldsPrefix: 'Missing profile details: {fields}.',
      manageRoadmapsLink: 'Manage Roadmaps',
      manageGoalsLink: 'Manage Goals',
      reviewGoalLink: 'Review & Confirm Goal',
      openExistingRoadmapLink: 'Open Existing Roadmap',
      startFreshAttempt: 'Start Fresh Generation',
      missingFieldLabels: {
        current_role: 'Current role',
        experience_level: 'Experience level',
        existing_skills: 'Skills',
        learning_preference: 'Learning preference',
        preferred_daily_hours: 'Daily study hours',
        timezone: 'Timezone',
        active_career_goal: 'Confirmed career goal',
      },
    },
    draft: {
      loadingSr: 'Loading roadmap draft...',
      unavailableTitle: 'Draft Roadmap unavailable',
      loadErrorFallback: 'Could not load this roadmap draft.',
      breadcrumbCurrent: 'Draft Review',
      archivedVersionBadge: 'Archived v{version}',
      draftVersionBadge: 'Draft v{version}',
      topicCapBadge: '{active} / {max} topics',
      subtitle:
        'Review the AI-generated phases and prerequisites, request structured revisions if needed, and lock when ready.',
      allRoadmaps: 'All Roadmaps',
      archivedAlertTitle: 'Archived roadmap — read-only',
      viewArchivedRoadmap: 'View Archived Roadmap',
      archivedAlertBody:
        'This roadmap is archived and read-only. Draft revisions and locking are disabled while your progress and skill evidence remain preserved.',
      generationDisabledTitle: 'Roadmap generation is temporarily disabled',
      generationDisabledBody:
        'You can read this existing draft in full, while AI revisions and locking are paused until generation is re-enabled.',
      staleAlertTitle: 'Stale draft — refresh required before locking',
      staleReasonFallback:
        'Your saved profile skills or career goal changed since this draft was generated. Refresh the draft to align with your latest profile before locking.',
      refreshing: 'Refreshing...',
      refreshStaleDraft: 'Refresh Stale Draft',
      largeGuardrailTitle: 'Large roadmap guardrail ({count} topics)',
      largeGuardrailFallback:
        'This roadmap contains {count} active topics (above the recommended soft cap of {max}). Explicit confirmation is required to lock it.',
      reviewNotesTitle: 'Review notes',
      actionsHeading: 'Review & Finalize Draft',
      actionsDescription:
        'Lock Draft v{version} into a tracked roadmap (Daily Plan is configured separately), or request an AI revision below.',
      openingRoadmap: 'Opening roadmap...',
      roadmapLocked: 'Roadmap locked',
      lockingRoadmap: 'Locking roadmap...',
      lockRoadmap: 'Lock Roadmap',
      staleInlineWarning:
        'Locking is disabled because this draft is stale. Refresh the stale draft below before locking.',
      confirmLargeCheckbox:
        'I confirm that I want to lock this large roadmap ({count} active topics, above the {max}-topic guideline).',
      reloadDraft: 'Reload Draft',
      updateFailedTitle: 'Draft update failed',
      refreshingJobTitle: 'Refreshing stale roadmap draft',
      revisingJobTitle: 'Revising your roadmap draft',
      terminalJobFallback:
        'This draft update could not be completed. Refresh the draft or adjust your request and try again.',
      validationEmpty:
        'Enter revision instructions between 1 and {max} characters.',
      validationMax: 'Revision instruction must not exceed {max} characters.',
      validationControlChars:
        'Revision instruction contains unsupported control characters.',
      revisionLabel: 'Revision instruction',
      revisionPlaceholder:
        'Example: Expand SQL indexing exercises in Phase 2 and keep Phase 1 concise.',
      revisionHelper: '1 to {max} characters (Unicode code points).',
      submittingRevision: 'Submitting revision...',
      submitRevision: 'Submit Revision',
      strategicSummaryHeading: 'Strategic Summary',
      aiRationaleSource: 'AI Roadmap Rationale',
      recommendedNextSteps: 'Recommended Next Steps',
      targetTag: '(Target)',
      phasesHeading: 'Phases & Topics',
      phasesHint:
        'Topics are managed through structured AI revisions to keep dependencies valid.',
    },
    detail: {
      loadingSr: 'Loading roadmap...',
      unavailableTitle: 'Roadmap unavailable',
      loadErrorFallback: 'Could not load this roadmap.',
      mergeDisabledGeneratorOff:
        'Roadmap generation is currently disabled for your account.',
      mergeDisabledOpenMerge:
        'Accept or reject the open merge proposal before creating a new one.',
      focusHoursNeededTitle:
        'Focus Roadmap updated — set your daily learning hours',
      focusHoursNeededMessage:
        'This roadmap is now your Focus Roadmap. Choose your preferred daily study hours to create its Daily Plan.',
      focusMissingPlanMessage:
        'This roadmap is now your Focus Roadmap. Create a Daily Plan to begin sequential daily lessons.',
      focusExistingPlanMessage:
        'This roadmap is now your Focus Roadmap, and its existing Daily Plan is active and ready.',
      mergeAcceptedTitle: 'Merge accepted',
      mergeAcceptedMessage:
        'Merge accepted — roadmap updated to v{version}.',
      mergeAcceptedWithLevel:
        'Merge accepted — roadmap updated to v{version}. Target level: {level}.',
      mergeRejectedTitle: 'Proposal rejected',
      mergeRejectedMessage: 'Proposal rejected. Roadmap unchanged.',
      undoSuccessTitle: 'Last merge undone',
      undoSuccessMessage: 'Last merge undone — restored v{version}.',
      summaryHeading: 'Roadmap Summary',
      nextStepsHeading: 'Next Steps',
      phasesHeading: 'Phases & Curriculum',
      activeTopicsCount: '{count} active topics',
      askMentor: 'Ask Mentor',
      askMentorAboutTopicAria: 'Ask Mentor about {title}',
      emptyLevelOutline:
        'No cross-level progression outline recorded for this version.',
      currentLevelBadge: 'Current Level',
      mergesHeading: 'Merge Proposals',
      mergesSubtitle:
        'Review proposed updates, Career Level transitions, and AI suggestions before applying changes to your locked roadmap.',
      loadingMergesSr: 'Loading merge proposals...',
      emptyMerges: 'No merge proposals yet for this roadmap.',
      hideChanges: 'Hide Changes',
      reviewChanges: 'Review Changes',
      viewChanges: 'View Changes',
      largeExpansionBadge: 'Large expansion',
      loadingMergeDiff: 'Loading merge diff preview...',
      loadMoreMerges: 'Load more proposals',
      versionHistoryTabHeading: 'Immutable Version History',
      currentActiveVersion: 'Current active: v{version}',
      loadingVersionsSr: 'Loading version history...',
      emptyVersions: 'No versions found for this roadmap.',
      versionItemTitle: 'Version v{version}',
      currentBadge: 'Current',
      staleBadge: 'Stale',
      loadingSnapshot: 'Loading snapshot...',
      loadOlderVersions: 'Load older versions',
      nonFocusBadge: 'Non-Focus',
      dailyPlanLink: 'Daily Plan',
      versionHistory: 'Version History',
      switchingFocus: 'Switching focus...',
      setAsFocusRoadmap: 'Set as Focus Roadmap',
      openDraftReview: 'Open Draft Review',
      lockedGeneratorDisabled:
        'Roadmap generation is currently disabled for your account. You can continue viewing your locked roadmap, reviewing or rejecting merge proposals, undoing an eligible merge, and browsing Version History.',
      undoBannerTitle: 'Undo available for last merge',
      undoBannerMessage:
        'You can restore your previous locked roadmap and future incomplete Daily Plan until you start a quiz on a post-merge study day.',
      undoing: 'Undoing...',
      undoLastMerge: 'Undo Last Merge',
      archivedBanner:
        'This roadmap is archived and read-only. Your learning progress and skill evidence remain preserved.',
      historicalBannerTitle: 'Viewing Version v{version} (Read-Only)',
      returnToCurrent: 'Return to Current',
      historicalBannerBody:
        'You are inspecting immutable snapshot v{version}. Switch back to see the active current version (v{currentVersion}).',
      roadmapNotesTitle: 'Roadmap notes',
      tabsLabel: 'Roadmap Sections',
      tabsAria: 'Roadmap detail views',
      tabActive: 'Active Roadmap',
      tabOutline: 'Level Outline',
      tabMerges: 'Merge Proposals',
      tabMergesWithCount: 'Merge Proposals ({count})',
      closeVersionHistoryAria: 'Close version history',
      archiveLockedDescription:
        'Archiving this roadmap also discontinues its linked career goal. For topic updates or Career Level changes on the same goal, use Request Change or Change Career Level (Merge) instead of archiving. Archiving preserves all learning progress, shared skill evidence, and daily plans. If this is your Focus Roadmap, focus will automatically reassign to another active locked roadmap if available.',
      undoModalTitle: 'Undo last accepted merge?',
      undoModalDescription:
        'This restores your immediately previous locked roadmap version and future incomplete Daily Plan days. Completed learning days and evidence are never rewritten. Once you start a quiz on a post-merge study day, undo closes permanently.',
      confirmUndo: 'Confirm Undo',
    },
    diff: {
      sectionAria: 'Roadmap merge proposal diff',
      requestQuote: 'Request: “{instruction}”',
      targetLevelBadge: 'Target: {level}',
      closePreviewAria: 'Close diff preview',
      staleBaseTitle: 'Roadmap version updated',
      reloadRoadmap: 'Reload roadmap',
      staleBaseBody:
        'This proposal was computed against v{baseVersion}, while the locked roadmap is now at v{currentVersion}. Accepting will require the latest version.',
      reloadLatestVersion: 'Reload latest version',
      sizeImpactHeading: 'Roadmap Size Impact',
      softLimitDescription:
        'Recommended soft limit: {limit} active topics.',
      dailyPlanImpactHeading: 'Daily Plan Impact',
      completedDaysSingular: '{count} completed day unchanged',
      completedDaysPlural: '{count} completed days unchanged',
      futureDaysSingular:
        '{count} future incomplete day may be reconciled after acceptance. This count is an estimate until acceptance.',
      futureDaysPlural:
        '{count} future incomplete days may be reconciled after acceptance. This count is an estimate until acceptance.',
      noActiveDailyPlan:
        'No active Daily Plan yet. Accepting updates your locked roadmap without modifying prior progress or skill evidence.',
      proposedOperationsHeading: 'Proposed Operations',
      changesCountSingular: '{count} change',
      changesCountPlural: '{count} changes',
      noOperations: 'No item-level operations recorded for this proposal.',
      defaultTopicTitle: 'Roadmap topic',
      priorityBadge: 'Priority: {priority}',
      metaClassification: 'Classification: {classification}',
      metaHoursGuidance: '~{hours} hrs guidance',
      ackLargeExpansion:
        'I acknowledge this merge expands the roadmap to {after} active topics (above the recommended soft limit of {softLimit}).',
      generatorDisabledAlert:
        'Roadmap updates are currently disabled for your account. You can still review this diff or reject the proposal.',
      rejecting: 'Rejecting...',
      rejectProposal: 'Reject Proposal',
      applyingMerge: 'Applying merge...',
      acceptMerge: 'Accept Merge',
    },
    mergeModal: {
      requestChangeTitle: 'Request Roadmap Change',
      description:
        '{roadmapTitle} · Current level: {level} (v{version}). Changes are prepared as a reviewable merge proposal—your locked roadmap never changes without your acceptance.',
      modeTabsAria: 'Merge request type',
      generatorDisabledAlert:
        'Roadmap generation is currently disabled for your account. Your existing roadmap, daily plan, and progress remain accessible.',
      failedLevelChangeTitle:
        'Career Level merge proposal could not be generated',
      failedUserRequestTitle:
        'Roadmap merge proposal could not be generated',
      failedBadge: 'Failed',
      failedJobFallback:
        "We couldn't generate this right now. Your information has been saved. Please try again.",
      failedReassurance:
        'Your locked roadmap and learning progress remain unchanged.',
      startDifferentRequest: 'Start a different request',
      preparingLevelChangeTitle: 'Preparing Career Level merge proposal',
      preparingUserRequestTitle: 'Preparing roadmap merge proposal',
      loadingDiffPreview: 'Loading generated diff preview...',
      previewFailedMessage:
        "Your merge proposal was generated, but we couldn't load the preview right now. Retry loading it without creating a duplicate request.",
      loadingProposal: 'Loading proposal...',
      retryLoadingProposal: 'Retry Loading Proposal',
      selectNewLevelLegend: 'Select new target Career Level',
      currentLevelChip: 'Current: {level}',
      proposedLevelChip: 'Proposed: {level}',
      selectLevelPlaceholder: 'Select a level',
      proposedTargetBadge: 'Proposed target',
      levelChangeInfo:
        'Your roadmap evolves in place without archiving. Existing completed days and learning evidence remain preserved, and skill states at the new level are evaluated against that level’s requirements.',
      optionalNotesLabel: 'Additional focus notes (optional)',
      instructionLabel: 'What would you like to change?',
      optionalNotesPlaceholder:
        'Optional: emphasize distributed systems, architecture reviews, or specific tools...',
      instructionPlaceholder:
        'e.g. Add OpenTelemetry observability and retire outdated topics...',
      instructionHelper:
        'Enter at least {min} characters to generate a merge proposal.',
      examplesHeading: 'Examples:',
      example1:
        'Add OpenTelemetry observability and structured logging topics',
      example2: 'Strengthen SQL indexing and query performance tuning',
      example3:
        'Retire outdated legacy topics and prioritize modern testing practices',
      validationOptionalNotesRange:
        'Optional notes must be between {min} and {max} characters.',
      validationInstructionMax:
        'Instruction must be {max} characters or fewer.',
      validationInstructionMin:
        'Describe the change in at least {min} characters.',
      validationLevelRequired:
        'Choose a Career Level different from the current roadmap level.',
      submittingRequest: 'Submitting request...',
      submitLevelChange: 'Generate Level Change Proposal',
      submitUserRequest: 'Generate Merge Proposal',
    },
    phaseCard: {
      estimatedHoursGuidance: '~{hours}h · Estimated time — Guidance only',
      hide: 'Hide',
      show: 'Show',
    },
    milestoneCard: {
      topicsFraction: '{completed} / {total} topics',
      progressAria: '{title}: {completed} of {total} topics completed',
      archivedSummarySingular:
        '{count} topic · Historical progress preserved (not shown in archived draft snapshot)',
      archivedSummaryPlural:
        '{count} topics · Historical progress preserved (not shown in archived draft snapshot)',
    },
  },
} as const;
