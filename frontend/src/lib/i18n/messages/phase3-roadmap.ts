/**
 * Phase 3 Cluster B (Roadmaps) bilingual message catalog.
 *
 * Exports `enRoadmap` (`as const`) and `bnRoadmap` containing the `roadmap` namespace,
 * with compile-time 1-to-1 deep key parity.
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
      startingLoading: 'Starting generation...',
      loadingTitle: 'Generating your roadmap draft',
      pausedTitle: 'Roadmap generation paused',
      pausedMessage:
        'New roadmap generation is currently disabled. Your existing roadmaps, versions, and learning progress remain accessible.',
      missingIdError:
        'Your roadmap was generated, but its identifier was missing. Open Roadmaps to view it.',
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

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };

export const bnRoadmap = {
  roadmap: {
    serverError: {
      title: 'সেবা সাময়িকভাবে অনুপলব্ধ',
      hubMessage:
        'এই মুহূর্তে আপনার রোডম্যাপগুলো লোড করা যায়নি। অনুগ্রহ করে একটু পরে আবার চেষ্টা করুন।',
      detailMessage:
        'এই মুহূর্তে এই রোডম্যাপটি লোড করা যায়নি। অনুগ্রহ করে একটু পরে আবার চেষ্টা করুন।',
      draftMessage:
        'এই মুহূর্তে এই রোডম্যাপ খসড়াটি লোড করা যায়নি। অনুগ্রহ করে একটু পরে আবার চেষ্টা করুন।',
    },
    common: {
      tryAgain: 'আবার চেষ্টা করুন',
      dismiss: 'বাতিল করুন',
      loadingMore: 'আরও লোড হচ্ছে...',
      backToRoadmaps: 'রোডম্যাপ তালিকায় ফিরুন',
      viewRoadmap: 'রোডম্যাপ দেখুন',
      breadcrumbAria: 'ব্রেডক্রাম্ব নেভিগেশন',
      roadmapsBreadcrumb: 'রোডম্যাপসমূহ',
      focusedRoadmap: 'সক্রিয় ফোকাস রোডম্যাপ',
      createDailyPlan: 'দৈনিক পরিকল্পনা তৈরি করুন',
      openToday: 'আজকের পড়াশোনা খুলুন',
      focusUpdatedTitle: 'ফোকাস রোডম্যাপ হালনাগাদ হয়েছে',
      archivedToastTitle: 'রোডম্যাপ আর্কাইভ করা হয়েছে',
      archivedToastMessage:
        'আপনার সকল শেখার অগ্রগতি, সম্মিলিত দক্ষতার প্রমাণ এবং দৈনিক পরিকল্পনা সংরক্ষিত আছে।',
      archivedToastReassignedMessage:
        'আপনার সকল শেখার অগ্রগতি, সম্মিলিত দক্ষতার প্রমাণ এবং দৈনিক পরিকল্পনা সংরক্ষিত আছে। ফোকাস স্বয়ংক্রিয়ভাবে আরেকটি সক্রিয় লক করা রোডম্যাপে স্থানান্তরিত হয়েছে।',
      archiveRoadmap: 'রোডম্যাপ আর্কাইভ করুন',
      archiveModalTitle: '"{roleName}" আর্কাইভ করবেন?',
      archiveModalTitleFallback: 'রোডম্যাপ আর্কাইভ করবেন?',
      archiveDraftDescription:
        'এই খসড়া রোডম্যাপটি আর্কাইভ করলে এর সাথে যুক্ত ক্যারিয়ার লক্ষ্যটিও বন্ধ হয়ে যাবে। আর্কাইভ করলে আপনার সকল শেখার অগ্রগতি, সম্মিলিত দক্ষতার প্রমাণ এবং দৈনিক পরিকল্পনা সংরক্ষিত থাকে।',
      requestChange: 'পরিবর্তনের অনুরোধ করুন',
      changeCareerLevel: 'ক্যারিয়ার স্তর পরিবর্তন করুন',
      careerLevelOutline: 'ক্যারিয়ার স্তরের রূপরেখা',
      currentSituation: 'বর্তমান অবস্থান',
      targetInterpretation: 'লক্ষ্যের ব্যাখ্যা',
      expectedCareerImpact: 'প্রত্যাশিত ক্যারিয়ার প্রভাব',
      versionShort: 'সংস্করণ {version}',
      baseVersionBadge: 'ভিত্তি সংস্করণ {version}',
      phaseLabel: 'ধাপ {phaseNo}',
      phaseHeading: 'ধাপ {phaseNo}: {title}',
      topicCountSingular: '{count}টি বিষয়',
      topicCountPlural: '{count}টি বিষয়',
      milestonePrefix: 'মাইলফলক: {title}',
      hoursShort: '{hours} ঘণ্টা',
      depthPrefix: 'গভীরতা: {depth}',
      prerequisitesPrefix: 'পূর্বশর্ত: {list}',
    },
    levels: {
      junior: 'জুনিয়র',
      mid: 'মিড-লেভেল',
      senior: 'সিনিয়র',
      juniorDescription:
        'মৌলিক ধারণা, নির্দেশিত প্রোডাকশন কাজ এবং পরিচ্ছন্ন ভিত্তি।',
      midDescription:
        'স্বাধীনভাবে কাজ সম্পন্ন করা, নির্ভরযোগ্যতার প্যাটার্ন, টেস্টিং এবং ডিবাগিং।',
      seniorDescription:
        'সিস্টেম ডিজাইনের ভারসাম্য, স্কেলেবিলিটি, অবজারভেবিলিটি এবং আর্কিটেকচার।',
    },
    statuses: {
      draft: 'খসড়া',
      locked: 'লক করা',
      archived: 'আর্কাইভ করা',
    },
    priorities: {
      core: 'মূল',
      supporting: 'সহায়ক',
      optional: 'ঐচ্ছিক',
    },
    gaps: {
      existing: 'বিদ্যমান দক্ষতা',
      transferable: 'স্থানান্তরযোগ্য',
      refresh: 'ঝালাই প্রয়োজন',
      strengthen: 'দৃঢ়করণ প্রয়োজন',
      missing: 'নতুন দক্ষতা',
    },
    versionOrigins: {
      ai: 'এআই তৈরি',
      user_request: 'ব্যবহারকারীর সংশোধন',
      merge: 'মার্জ গৃহীত',
      undo: 'মার্জ পূর্বাবস্থায় ফেরানো',
    },
    versionStates: {
      locked: 'লক করা',
      superseded: 'প্রতিস্থাপিত',
      restored: 'পুনরুদ্ধারকৃত',
      draft: 'খসড়া',
    },
    mergeOrigins: {
      user_request: 'ব্যবহারকারীর অনুরোধ',
      level_change: 'ক্যারিয়ার স্তর পরিবর্তন',
      ai_proposal: 'এআই প্রস্তাব',
    },
    mergeStatuses: {
      proposed: 'পর্যালোচনার অপেক্ষায়',
      accepted: 'গৃহীত',
      rejected: 'প্রত্যাখ্যাত',
      undone: 'পূর্বাবস্থায় ফেরানো',
      superseded: 'প্রতিস্থাপিত',
    },
    mergeOps: {
      add_topic: 'যোগ করা হয়েছে',
      update_topic: 'হালনাগাদ করা হয়েছে',
      reprioritize: 'অগ্রাধিকার পরিবর্তিত',
      reclassify: 'শ্রেণিবিন্যাস পরিবর্তিত',
      retire_topic: 'অব্যাহতি দেওয়া হয়েছে',
    },
    phaseStatuses: {
      draft: 'খসড়া',
      locked: 'লক করা',
      level_outline: 'শুধুমাত্র রূপরেখা',
      completed: 'সম্পন্ন',
      in_progress: 'চলমান',
      upcoming: 'আসন্ন',
    },
    milestoneStatuses: {
      pending: 'অপেক্ষমাণ',
      in_progress: 'চলমান',
      completed: 'সম্পন্ন',
      archived: 'আর্কাইভ করা',
    },
    hub: {
      eyebrow: 'শেখার পথসমূহ',
      title: 'আপনার রোডম্যাপসমূহ',
      subtitle:
        'খসড়া রোডম্যাপ পর্যালোচনা করুন, আপনার সক্রিয় ফোকাস রোডম্যাপ পরিবর্তন করুন অথবা আর্কাইভ করা ক্যারিয়ার পথ দেখুন।',
      manageGoalsCta: 'লক্ষ্য ও প্রোফাইল পরিচালনা করুন',
      generationDisabledTitle: 'নতুন রোডম্যাপ তৈরি সাময়িকভাবে বন্ধ আছে',
      generationDisabledMessage:
        'নতুন রোডম্যাপ তৈরি বন্ধ থাকলেও আপনার বিদ্যমান লক করা, খসড়া এবং আর্কাইভ করা রোডম্যাপগুলো দেখা ও পরিচালনা করা যাবে।',
      listSectionAria: 'রোডম্যাপ ফিল্টার ও তালিকা',
      filterTabsAria: 'অবস্থা অনুযায়ী রোডম্যাপ ফিল্টার করুন',
      filterAll: 'সবগুলো',
      loadingSr: 'রোডম্যাপ লোড হচ্ছে...',
      loadErrorTitle: 'রোডম্যাপ লোড করা যায়নি',
      emptyAllTitle: 'এখনও কোনো রোডম্যাপ নেই',
      emptyLockedTitle: 'কোনো লক করা রোডম্যাপ পাওয়া যায়নি',
      emptyDraftTitle: 'কোনো খসড়া রোডম্যাপ পাওয়া যায়নি',
      emptyArchivedTitle: 'কোনো আর্কাইভ করা রোডম্যাপ পাওয়া যায়নি',
      emptyAllDescription:
        'আপনার প্রথম ব্যক্তিগতকৃত রোডম্যাপ খসড়া তৈরি করতে প্রোফাইল সম্পূর্ণ করুন এবং একটি ক্যারিয়ার লক্ষ্য নিশ্চিত করুন।',
      emptyFilteredDescription:
        'অন্য ধাপের রোডম্যাপ দেখতে অবস্থার ট্যাব পরিবর্তন করুন।',
      viewArchive: 'আর্কাইভ দেখুন',
      reviewDraft: 'খসড়া পর্যালোচনা করুন',
      statusArchived:
        'আর্কাইভ করা · শুধুমাত্র পঠনযোগ্য। অগ্রগতি ও দক্ষতার প্রমাণ সংরক্ষিত আছে।',
      statusDraft:
        'পর্যালোচনার অপেক্ষায় — এআই দিয়ে সংশোধন করুন অথবা প্রস্তুত হলে লক করুন।',
      statusOpenDraft:
        'বর্তমান সংস্করণ {currentVersion} · খোলা খসড়া সংস্করণ {draftVersion}',
      statusDailyPlanActive: 'দৈনিক পরিকল্পনা সক্রিয়',
      statusNoDailyPlan: 'এখনও কোনো দৈনিক পরিকল্পনা তৈরি হয়নি',
      staleDraftBadge: 'পুরোনো খসড়া',
      openMergeProposal: 'খোলা মার্জ প্রস্তাব',
      readOnlyArchive: 'শুধুমাত্র পঠনযোগ্য আর্কাইভ',
      archiveButton: 'আর্কাইভ করুন',
      updatingFocus: 'হালনাগাদ হচ্ছে...',
      setAsFocus: 'ফোকাস হিসেবে নির্ধারণ করুন',
      loadMore: 'আরও রোডম্যাপ লোড করুন',
      focusHoursNeededTitle:
        'ফোকাস রোডম্যাপ হালনাগাদ হয়েছে — দৈনিক পড়ার সময় নির্ধারণ প্রয়োজন',
      focusHoursNeededMessage:
        'আপনার ফোকাস রোডম্যাপ সক্রিয় হয়েছে। এর দৈনিক পরিকল্পনা তৈরি করতে আপনার পছন্দের দৈনিক পড়ার সময় বেছে নিন।',
      focusMissingPlanMessage:
        'এই রোডম্যাপটি এখন আপনার ফোকাস রোডম্যাপ। প্রতিদিনের পাঠ শুরু করতে প্রস্তুত হলে একটি দৈনিক পরিকল্পনা তৈরি করুন।',
      focusExistingPlanMessage:
        'এই রোডম্যাপটি এখন আপনার ফোকাস রোডম্যাপ, এবং এর বিদ্যমান দৈনিক পরিকল্পনাটি সক্রিয় রয়েছে।',
      archiveLockedDescription:
        'এই রোডম্যাপটি আর্কাইভ করলে এর সাথে যুক্ত ক্যারিয়ার লক্ষ্যটিও বন্ধ হয়ে যাবে। একই লক্ষ্যে বিষয় হালনাগাদ বা ক্যারিয়ার স্তর পরিবর্তনের জন্য আর্কাইভ না করে রোডম্যাপটি খুলে পরিবর্তনের অনুরোধ বা ক্যারিয়ার স্তর পরিবর্তন (মার্জ) ব্যবহার করুন। আর্কাইভ করলে সকল শেখার অগ্রগতি, সম্মিলিত দক্ষতার প্রমাণ এবং দৈনিক পরিকল্পনা সংরক্ষিত থাকে। এটি আপনার ফোকাস রোডম্যাপ হলে উপলব্ধ থাকলে ফোকাস স্বয়ংক্রিয়ভাবে আরেকটি সক্রিয় লক করা রোডম্যাপে স্থানান্তরিত হবে।',
    },
    generate: {
      buttonLabel: 'রোডম্যাপ খসড়া তৈরি করুন',
      startingLoading: 'তৈরি শুরু হচ্ছে...',
      loadingTitle: 'আপনার রোডম্যাপ খসড়া তৈরি হচ্ছে',
      pausedTitle: 'রোডম্যাপ তৈরি সাময়িকভাবে স্থগিত',
      pausedMessage:
        'নতুন রোডম্যাপ তৈরি বর্তমানে বন্ধ আছে। আপনার বিদ্যমান রোডম্যাপ, সংস্করণ এবং শেখার অগ্রগতি সচল রয়েছে।',
      missingIdError:
        'আপনার রোডম্যাপ তৈরি হয়েছে, তবে এর শনাক্তকারী পাওয়া যায়নি। দেখতে রোডম্যাপ তালিকায় যান।',
    },
    draft: {
      loadingSr: 'রোডম্যাপ খসড়া লোড হচ্ছে...',
      unavailableTitle: 'খসড়া রোডম্যাপ অনুপলব্ধ',
      loadErrorFallback: 'এই রোডম্যাপ খসড়াটি লোড করা যায়নি।',
      breadcrumbCurrent: 'খসড়া পর্যালোচনা',
      archivedVersionBadge: 'আর্কাইভ সংস্করণ {version}',
      draftVersionBadge: 'খসড়া সংস্করণ {version}',
      topicCapBadge: '{active} / {max}টি বিষয়',
      subtitle:
        'এআই-তৈরি ধাপ ও পূর্বশর্তগুলো পর্যালোচনা করুন, প্রয়োজনে কাঠামোবদ্ধ সংশোধনের অনুরোধ জানান এবং প্রস্তুত হলে লক করুন।',
      allRoadmaps: 'সকল রোডম্যাপ',
      archivedAlertTitle: 'আর্কাইভ করা রোডম্যাপ — শুধুমাত্র পঠনযোগ্য',
      viewArchivedRoadmap: 'আর্কাইভ করা রোডম্যাপ দেখুন',
      archivedAlertBody:
        'এই রোডম্যাপটি আর্কাইভ করা এবং শুধুমাত্র পঠনযোগ্য। খসড়া সংশোধন ও লক করা বন্ধ রয়েছে, তবে আপনার অগ্রগতি ও দক্ষতার প্রমাণ সংরক্ষিত আছে।',
      generationDisabledTitle: 'রোডম্যাপ তৈরি সাময়িকভাবে বন্ধ আছে',
      generationDisabledBody:
        'আপনি এই বিদ্যমান খসড়াটি সম্পূর্ণ পড়তে পারবেন, তবে পুনরায় চালু না হওয়া পর্যন্ত এআই সংশোধন এবং লক করা স্থগিত থাকবে।',
      staleAlertTitle: 'পুরোনো খসড়া — লক করার আগে হালনাগাদ প্রয়োজন',
      staleReasonFallback:
        'এই খসড়া তৈরির পর আপনার সংরক্ষিত প্রোফাইল দক্ষতা বা ক্যারিয়ার লক্ষ্য পরিবর্তিত হয়েছে। লক করার আগে সর্বশেষ প্রোফাইলের সাথে সামঞ্জস্য করতে খসড়াটি হালনাগাদ করুন।',
      refreshing: 'হালনাগাদ হচ্ছে...',
      refreshStaleDraft: 'পুরোনো খসড়া হালনাগাদ করুন',
      largeGuardrailTitle: 'বৃহৎ রোডম্যাপ সতর্কতা ({count}টি বিষয়)',
      largeGuardrailFallback:
        'এই রোডম্যাপে {count}টি সক্রিয় বিষয় রয়েছে (প্রস্তাবিত {max}টি বিষয়ের সীমার চেয়ে বেশি)। এটি লক করতে আপনার সুস্পষ্ট নিশ্চিতকরণ প্রয়োজন।',
      reviewNotesTitle: 'পর্যালোচনা নোট',
      actionsHeading: 'খসড়া পর্যালোচনা ও চূড়ান্ত করুন',
      actionsDescription:
        'খসড়া সংস্করণ {version}-কে ট্র্যাকযোগ্য রোডম্যাপ হিসেবে লক করুন (দৈনিক পরিকল্পনা আলাদাভাবে নির্ধারণ করা হয়), অথবা নিচে এআই সংশোধনের অনুরোধ জানান।',
      openingRoadmap: 'রোডম্যাপ খোলা হচ্ছে...',
      roadmapLocked: 'রোডম্যাপ লক হয়েছে',
      lockingRoadmap: 'রোডম্যাপ লক করা হচ্ছে...',
      lockRoadmap: 'রোডম্যাপ লক করুন',
      staleInlineWarning:
        'খসড়াটি পুরোনো হওয়ায় লক করা বন্ধ রয়েছে। লক করার আগে নিচ থেকে পুরোনো খসড়াটি হালনাগাদ করুন।',
      confirmLargeCheckbox:
        'আমি নিশ্চিত করছি যে আমি এই বৃহৎ রোডম্যাপটি লক করতে চাই ({count}টি সক্রিয় বিষয়, যা {max}টি বিষয়ের নির্দেশনার চেয়ে বেশি)।',
      reloadDraft: 'খসড়া পুনরায় লোড করুন',
      updateFailedTitle: 'খসড়া হালনাগাদ ব্যর্থ হয়েছে',
      refreshingJobTitle: 'পুরোনো রোডম্যাপ খসড়া হালনাগাদ করা হচ্ছে',
      revisingJobTitle: 'আপনার রোডম্যাপ খসড়া সংশোধন করা হচ্ছে',
      terminalJobFallback:
        'এই খসড়া হালনাগাদ সম্পন্ন করা যায়নি। খসড়াটি পুনরায় লোড করুন অথবা আপনার অনুরোধ পরিবর্তন করে আবার চেষ্টা করুন।',
      validationEmpty:
        '১ থেকে {max} অক্ষরের মধ্যে সংশোধনের নির্দেশনা লিখুন।',
      validationMax:
        'সংশোধনের নির্দেশনা {max} অক্ষরের বেশি হতে পারবে না।',
      validationControlChars:
        'সংশোধনের নির্দেশনায় অসমর্থিত কন্ট্রোল অক্ষর রয়েছে।',
      revisionLabel: 'সংশোধনের নির্দেশনা',
      revisionPlaceholder:
        'উদাহরণ: ধাপ ২-এ এসকিউএল ইনডেক্সিং অনুশীলন বাড়ান এবং ধাপ ১ সংক্ষিপ্ত রাখুন।',
      revisionHelper: '১ থেকে {max} অক্ষর (ইউনিকোড কোড পয়েন্ট)।',
      submittingRevision: 'সংশোধন জমা দেওয়া হচ্ছে...',
      submitRevision: 'সংশোধন জমা দিন',
      strategicSummaryHeading: 'কৌশলগত সারসংক্ষেপ',
      aiRationaleSource: 'এআই রোডম্যাপ যুক্তি',
      recommendedNextSteps: 'প্রস্তাবিত পরবর্তী পদক্ষেপ',
      targetTag: '(লক্ষ্য)',
      phasesHeading: 'ধাপ ও বিষয়সমূহ',
      phasesHint:
        'নির্ভরতা সঠিক রাখতে বিষয়গুলো কাঠামোবদ্ধ এআই সংশোধনের মাধ্যমে পরিচালিত হয়।',
    },
    detail: {
      loadingSr: 'রোডম্যাপ লোড হচ্ছে...',
      unavailableTitle: 'রোডম্যাপ অনুপলব্ধ',
      loadErrorFallback: 'এই রোডম্যাপটি লোড করা যায়নি।',
      mergeDisabledGeneratorOff:
        'আপনার অ্যাকাউন্টের জন্য রোডম্যাপ তৈরি বর্তমানে বন্ধ রয়েছে।',
      mergeDisabledOpenMerge:
        'নতুন প্রস্তাব তৈরি করার আগে চলমান মার্জ প্রস্তাবটি গ্রহণ বা প্রত্যাখ্যান করুন।',
      focusHoursNeededTitle:
        'ফোকাস রোডম্যাপ হালনাগাদ হয়েছে — দৈনিক পড়ার সময় নির্ধারণ করুন',
      focusHoursNeededMessage:
        'এই রোডম্যাপটি এখন আপনার ফোকাস রোডম্যাপ। এর দৈনিক পরিকল্পনা তৈরি করতে আপনার পছন্দের দৈনিক পড়ার সময় বেছে নিন।',
      focusMissingPlanMessage:
        'এই রোডম্যাপটি এখন আপনার ফোকাস রোডম্যাপ। ধারাবাহিক দৈনিক পাঠ শুরু করতে একটি দৈনিক পরিকল্পনা তৈরি করুন।',
      focusExistingPlanMessage:
        'এই রোডম্যাপটি এখন আপনার ফোকাস রোডম্যাপ, এবং এর বিদ্যমান দৈনিক পরিকল্পনাটি সক্রিয় ও প্রস্তুত রয়েছে।',
      mergeAcceptedTitle: 'মার্জ গৃহীত হয়েছে',
      mergeAcceptedMessage:
        'মার্জ গৃহীত হয়েছে — রোডম্যাপ সংস্করণ {version}-এ হালনাগাদ হয়েছে।',
      mergeAcceptedWithLevel:
        'মার্জ গৃহীত হয়েছে — রোডম্যাপ সংস্করণ {version}-এ হালনাগাদ হয়েছে। লক্ষ্য স্তর: {level}।',
      mergeRejectedTitle: 'প্রস্তাব প্রত্যাখ্যাত হয়েছে',
      mergeRejectedMessage: 'প্রস্তাব প্রত্যাখ্যাত হয়েছে। রোডম্যাপ অপরিবর্তিত আছে।',
      undoSuccessTitle: 'সর্বশেষ মার্জ পূর্বাবস্থায় ফেরানো হয়েছে',
      undoSuccessMessage:
        'সর্বশেষ মার্জ পূর্বাবস্থায় ফেরানো হয়েছে — সংস্করণ {version} পুনরুদ্ধার হয়েছে।',
      summaryHeading: 'রোডম্যাপ সারসংক্ষেপ',
      nextStepsHeading: 'পরবর্তী পদক্ষেপ',
      phasesHeading: 'ধাপ ও পাঠ্যক্রম',
      activeTopicsCount: '{count}টি সক্রিয় বিষয়',
      askMentor: 'মেন্টরকে জিজ্ঞাসা করুন',
      askMentorAboutTopicAria: '{title} বিষয়ে মেন্টরকে জিজ্ঞাসা করুন',
      emptyLevelOutline:
        'এই সংস্করণের জন্য কোনো স্তরভিত্তিক অগ্রগতির রূপরেখা সংরক্ষিত নেই।',
      currentLevelBadge: 'বর্তমান স্তর',
      mergesHeading: 'মার্জ প্রস্তাবসমূহ',
      mergesSubtitle:
        'আপনার লক করা রোডম্যাপে পরিবর্তন প্রয়োগ করার আগে প্রস্তাবিত হালনাগাদ, ক্যারিয়ার স্তর পরিবর্তন এবং এআই পরামর্শ পর্যালোচনা করুন।',
      loadingMergesSr: 'মার্জ প্রস্তাবসমূহ লোড হচ্ছে...',
      emptyMerges: 'এই রোডম্যাপের জন্য এখনও কোনো মার্জ প্রস্তাব নেই।',
      hideChanges: 'পরিবর্তন লুকান',
      reviewChanges: 'পরিবর্তন পর্যালোচনা করুন',
      viewChanges: 'পরিবর্তন দেখুন',
      largeExpansionBadge: 'বৃহৎ সম্প্রসারণ',
      loadingMergeDiff: 'মার্জ পার্থক্যের প্রিভিউ লোড হচ্ছে...',
      loadMoreMerges: 'আরও প্রস্তাব লোড করুন',
      versionHistoryTabHeading: 'অপরিবর্তনীয় সংস্করণ ইতিহাস',
      currentActiveVersion: 'বর্তমান সক্রিয়: সংস্করণ {version}',
      loadingVersionsSr: 'সংস্করণ ইতিহাস লোড হচ্ছে...',
      emptyVersions: 'এই রোডম্যাপের জন্য কোনো সংস্করণ পাওয়া যায়নি।',
      versionItemTitle: 'সংস্করণ {version}',
      currentBadge: 'বর্তমান',
      staleBadge: 'পুরোনো',
      loadingSnapshot: 'স্ন্যাপশট লোড হচ্ছে...',
      loadOlderVersions: 'পুরোনো সংস্করণ লোড করুন',
      nonFocusBadge: 'ফোকাস নয়',
      dailyPlanLink: 'দৈনিক পরিকল্পনা',
      versionHistory: 'সংস্করণ ইতিহাস',
      switchingFocus: 'ফোকাস পরিবর্তন হচ্ছে...',
      setAsFocusRoadmap: 'ফোকাস রোডম্যাপ হিসেবে নির্ধারণ করুন',
      openDraftReview: 'খসড়া পর্যালোচনা খুলুন',
      lockedGeneratorDisabled:
        'আপনার অ্যাকাউন্টের জন্য রোডম্যাপ তৈরি বর্তমানে বন্ধ রয়েছে। আপনি আপনার লক করা রোডম্যাপ দেখা, মার্জ প্রস্তাব পর্যালোচনা বা প্রত্যাখ্যান করা, যোগ্য মার্জ পূর্বাবস্থায় ফেরানো এবং সংস্করণ ইতিহাস দেখা চালিয়ে যেতে পারবেন।',
      undoBannerTitle: 'সর্বশেষ মার্জ পূর্বাবস্থায় ফেরানো সম্ভব',
      undoBannerMessage:
        'মার্জ-পরবর্তী কোনো পড়ার দিনে কুইজ শুরু করার আগ পর্যন্ত আপনি পূর্ববর্তী লক করা রোডম্যাপ এবং ভবিষ্যতের অসম্পূর্ণ দৈনিক পরিকল্পনা পুনরুদ্ধার করতে পারবেন।',
      undoing: 'পূর্বাবস্থায় ফেরানো হচ্ছে...',
      undoLastMerge: 'সর্বশেষ মার্জ পূর্বাবস্থায় ফেরান',
      archivedBanner:
        'এই রোডম্যাপটি আর্কাইভ করা এবং শুধুমাত্র পঠনযোগ্য। আপনার শেখার অগ্রগতি ও দক্ষতার প্রমাণ সংরক্ষিত আছে।',
      historicalBannerTitle:
        'সংস্করণ {version} দেখছেন (শুধুমাত্র পঠনযোগ্য)',
      returnToCurrent: 'বর্তমান সংস্করণে ফিরুন',
      historicalBannerBody:
        'আপনি অপরিবর্তনীয় স্ন্যাপশট সংস্করণ {version} পরিদর্শন করছেন। বর্তমান সক্রিয় সংস্করণ (সংস্করণ {currentVersion}) দেখতে ফিরে যান।',
      roadmapNotesTitle: 'রোডম্যাপ নোট',
      tabsLabel: 'রোডম্যাপ বিভাগসমূহ',
      tabsAria: 'রোডম্যাপ বিস্তারিত দৃশ্য',
      tabActive: 'সক্রিয় রোডম্যাপ',
      tabOutline: 'স্তরের রূপরেখা',
      tabMerges: 'মার্জ প্রস্তাব',
      tabMergesWithCount: 'মার্জ প্রস্তাব ({count})',
      closeVersionHistoryAria: 'সংস্করণ ইতিহাস বন্ধ করুন',
      archiveLockedDescription:
        'এই রোডম্যাপটি আর্কাইভ করলে এর সাথে যুক্ত ক্যারিয়ার লক্ষ্যটিও বন্ধ হয়ে যাবে। একই লক্ষ্যে বিষয় হালনাগাদ বা ক্যারিয়ার স্তর পরিবর্তনের জন্য আর্কাইভ না করে পরিবর্তনের অনুরোধ বা ক্যারিয়ার স্তর পরিবর্তন (মার্জ) ব্যবহার করুন। আর্কাইভ করলে সকল শেখার অগ্রগতি, সম্মিলিত দক্ষতার প্রমাণ এবং দৈনিক পরিকল্পনা সংরক্ষিত থাকে। এটি আপনার ফোকাস রোডম্যাপ হলে উপলব্ধ থাকলে ফোকাস স্বয়ংক্রিয়ভাবে আরেকটি সক্রিয় লক করা রোডম্যাপে স্থানান্তরিত হবে।',
      undoModalTitle: 'সর্বশেষ গৃহীত মার্জ পূর্বাবস্থায় ফেরাবেন?',
      undoModalDescription:
        'এটি আপনার তাৎক্ষণিক পূর্ববর্তী লক করা রোডম্যাপ সংস্করণ এবং ভবিষ্যতের অসম্পূর্ণ দৈনিক পরিকল্পনার দিনগুলো পুনরুদ্ধার করবে। সম্পন্ন হওয়া শেখার দিন ও প্রমাণ কখনও পরিবর্তিত হয় না। মার্জ-পরবর্তী পড়ার দিনে কুইজ শুরু করলে পূর্বাবস্থায় ফেরানোর সুযোগ স্থায়ীভাবে বন্ধ হয়ে যাবে।',
      confirmUndo: 'পূর্বাবস্থায় ফেরানো নিশ্চিত করুন',
    },
    diff: {
      sectionAria: 'রোডম্যাপ মার্জ প্রস্তাবের পার্থক্য',
      requestQuote: 'অনুরোধ: “{instruction}”',
      targetLevelBadge: 'লক্ষ্য: {level}',
      closePreviewAria: 'পার্থক্যের প্রিভিউ বন্ধ করুন',
      staleBaseTitle: 'রোডম্যাপ সংস্করণ হালনাগাদ হয়েছে',
      reloadRoadmap: 'রোডম্যাপ পুনরায় লোড করুন',
      staleBaseBody:
        'এই প্রস্তাবটি সংস্করণ {baseVersion}-এর ওপর ভিত্তি করে তৈরি হয়েছিল, কিন্তু লক করা রোডম্যাপটি এখন সংস্করণ {currentVersion}-এ রয়েছে। গ্রহণ করতে সর্বশেষ সংস্করণ প্রয়োজন হবে।',
      reloadLatestVersion: 'সর্বশেষ সংস্করণ লোড করুন',
      sizeImpactHeading: 'রোডম্যাপ আকারের প্রভাব',
      softLimitDescription: 'প্রস্তাবিত সীমা: {limit}টি সক্রিয় বিষয়।',
      dailyPlanImpactHeading: 'দৈনিক পরিকল্পনার প্রভাব',
      completedDaysSingular: '{count}টি সম্পন্ন দিন অপরিবর্তিত',
      completedDaysPlural: '{count}টি সম্পন্ন দিন অপরিবর্তিত',
      futureDaysSingular:
        'গ্রহণের পর ভবিষ্যতের {count}টি অসম্পূর্ণ দিন সমন্বয় হতে পারে। গ্রহণ না করা পর্যন্ত এই সংখ্যাটি আনুমানিক।',
      futureDaysPlural:
        'গ্রহণের পর ভবিষ্যতের {count}টি অসম্পূর্ণ দিন সমন্বয় হতে পারে। গ্রহণ না করা পর্যন্ত এই সংখ্যাটি আনুমানিক।',
      noActiveDailyPlan:
        'এখনও কোনো সক্রিয় দৈনিক পরিকল্পনা নেই। গ্রহণ করলে পূর্বের অগ্রগতি বা দক্ষতার প্রমাণ না বদলেই আপনার লক করা রোডম্যাপ হালনাগাদ হবে।',
      proposedOperationsHeading: 'প্রস্তাবিত পরিবর্তনসমূহ',
      changesCountSingular: '{count}টি পরিবর্তন',
      changesCountPlural: '{count}টি পরিবর্তন',
      noOperations:
        'এই প্রস্তাবের জন্য কোনো বিষয়ভিত্তিক পরিবর্তন নথিভুক্ত নেই।',
      defaultTopicTitle: 'রোডম্যাপ বিষয়',
      priorityBadge: 'অগ্রাধিকার: {priority}',
      metaClassification: 'শ্রেণিবিন্যাস: {classification}',
      metaHoursGuidance: '~{hours} ঘণ্টা নির্দেশনামূলক',
      ackLargeExpansion:
        'আমি স্বীকার করছি যে এই মার্জ রোডম্যাপটিকে {after}টি সক্রিয় বিষয়ে বিস্তৃত করবে (প্রস্তাবিত {softLimit}টি বিষয়ের সীমার চেয়ে বেশি)।',
      generatorDisabledAlert:
        'আপনার অ্যাকাউন্টের জন্য রোডম্যাপ হালনাগাদ বর্তমানে বন্ধ রয়েছে। আপনি এখনও এই পার্থক্যটি পর্যালোচনা করতে বা প্রস্তাবটি প্রত্যাখ্যান করতে পারবেন।',
      rejecting: 'প্রত্যাখ্যান করা হচ্ছে...',
      rejectProposal: 'প্রস্তাব প্রত্যাখ্যান করুন',
      applyingMerge: 'মার্জ প্রয়োগ হচ্ছে...',
      acceptMerge: 'মার্জ গ্রহণ করুন',
    },
    mergeModal: {
      requestChangeTitle: 'রোডম্যাপ পরিবর্তনের অনুরোধ',
      description:
        '{roadmapTitle} · বর্তমান স্তর: {level} (সংস্করণ {version})। পরিবর্তনগুলো পর্যালোচনাযোগ্য মার্জ প্রস্তাব হিসেবে তৈরি করা হয়—আপনার সম্মতি ছাড়া লক করা রোডম্যাপ কখনও পরিবর্তিত হয় না।',
      modeTabsAria: 'মার্জ অনুরোধের ধরন',
      generatorDisabledAlert:
        'আপনার অ্যাকাউন্টের জন্য রোডম্যাপ তৈরি বর্তমানে বন্ধ রয়েছে। আপনার বিদ্যমান রোডম্যাপ, দৈনিক পরিকল্পনা এবং অগ্রগতি সচল রয়েছে।',
      failedLevelChangeTitle:
        'ক্যারিয়ার স্তর পরিবর্তনের মার্জ প্রস্তাব তৈরি করা যায়নি',
      failedUserRequestTitle: 'রোডম্যাপ মার্জ প্রস্তাব তৈরি করা যায়নি',
      failedBadge: 'ব্যর্থ',
      failedJobFallback:
        'এই মুহূর্তে এটি তৈরি করা যায়নি। আপনার তথ্য সংরক্ষিত রয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      failedReassurance:
        'আপনার লক করা রোডম্যাপ এবং শেখার অগ্রগতি অপরিবর্তিত রয়েছে।',
      startDifferentRequest: 'নতুন অনুরোধ শুরু করুন',
      preparingLevelChangeTitle:
        'ক্যারিয়ার স্তর পরিবর্তনের মার্জ প্রস্তাব প্রস্তুত হচ্ছে',
      preparingUserRequestTitle: 'রোডম্যাপ মার্জ প্রস্তাব প্রস্তুত হচ্ছে',
      loadingDiffPreview: 'তৈরি হওয়া পার্থক্যের প্রিভিউ লোড হচ্ছে...',
      previewFailedMessage:
        'আপনার মার্জ প্রস্তাবটি তৈরি হয়েছে, তবে এই মুহূর্তে প্রিভিউ লোড করা যায়নি। নতুন অনুরোধ তৈরি না করেই আবার লোড করার চেষ্টা করুন।',
      loadingProposal: 'প্রস্তাব লোড হচ্ছে...',
      retryLoadingProposal: 'প্রস্তাব পুনরায় লোড করুন',
      selectNewLevelLegend: 'নতুন লক্ষ্য ক্যারিয়ার স্তর নির্বাচন করুন',
      currentLevelChip: 'বর্তমান: {level}',
      proposedLevelChip: 'প্রস্তাবিত: {level}',
      selectLevelPlaceholder: 'একটি স্তর নির্বাচন করুন',
      proposedTargetBadge: 'প্রস্তাবিত লক্ষ্য',
      levelChangeInfo:
        'আর্কাইভ না করেই আপনার রোডম্যাপটি এখানে হালনাগাদ হয়। সম্পন্ন হওয়া দিন এবং শেখার প্রমাণ সংরক্ষিত থাকে, এবং নতুন স্তরে দক্ষতার অবস্থা সেই স্তরের মানদণ্ড অনুযায়ী মূল্যায়িত হয়।',
      optionalNotesLabel: 'অতিরিক্ত ফোকাস নোট (ঐচ্ছিক)',
      instructionLabel: 'আপনি কী পরিবর্তন করতে চান?',
      optionalNotesPlaceholder:
        'ঐচ্ছিক: ডিস্ট্রিবিউটেড সিস্টেম, আর্কিটেকচার রিভিউ বা নির্দিষ্ট টুলের ওপর গুরুত্ব দিন...',
      instructionPlaceholder:
        'যেমন: ওপেনটেলিমেট্রি অবজারভেবিলিটি যোগ করুন এবং পুরোনো বিষয় বাদ দিন...',
      instructionHelper:
        'মার্জ প্রস্তাব তৈরি করতে কমপক্ষে {min}টি অক্ষর লিখুন।',
      examplesHeading: 'উদাহরণ:',
      example1:
        'ওপেনটেলিমেট্রি অবজারভেবিলিটি এবং কাঠামোবদ্ধ লগিং বিষয় যোগ করুন',
      example2:
        'এসকিউএল ইনডেক্সিং এবং কুয়েরি পারফরম্যান্স টিউনিং আরও শক্তিশালী করুন',
      example3:
        'পুরোনো লিগ্যাসি বিষয় বাদ দিন এবং আধুনিক টেস্টিং অনুশীলনকে অগ্রাধিকার দিন',
      validationOptionalNotesRange:
        'ঐচ্ছিক নোট {min} থেকে {max} অক্ষরের মধ্যে হতে হবে।',
      validationInstructionMax:
        'নির্দেশনা {max} অক্ষর বা তার কম হতে হবে।',
      validationInstructionMin:
        'কমপক্ষে {min} অক্ষরে পরিবর্তনটি বর্ণনা করুন।',
      validationLevelRequired:
        'বর্তমান রোডম্যাপ স্তরের চেয়ে ভিন্ন একটি ক্যারিয়ার স্তর নির্বাচন করুন।',
      submittingRequest: 'অনুরোধ জমা দেওয়া হচ্ছে...',
      submitLevelChange: 'স্তর পরিবর্তনের প্রস্তাব তৈরি করুন',
      submitUserRequest: 'মার্জ প্রস্তাব তৈরি করুন',
    },
    phaseCard: {
      estimatedHoursGuidance:
        '~{hours} ঘণ্টা · আনুমানিক সময় — শুধুমাত্র নির্দেশনামূলক',
      hide: 'লুকান',
      show: 'দেখান',
    },
    milestoneCard: {
      topicsFraction: '{completed} / {total}টি বিষয়',
      progressAria: '{title}: {total}টি বিষয়ের মধ্যে {completed}টি সম্পন্ন',
      archivedSummarySingular:
        '{count}টি বিষয় · পূর্বের অগ্রগতি সংরক্ষিত (আর্কাইভ করা খসড়া স্ন্যাপশটে প্রদর্শিত নয়)',
      archivedSummaryPlural:
        '{count}টি বিষয় · পূর্বের অগ্রগতি সংরক্ষিত (আর্কাইভ করা খসড়া স্ন্যাপশটে প্রদর্শিত নয়)',
    },
  },
} as const satisfies Widen<typeof enRoadmap>;
