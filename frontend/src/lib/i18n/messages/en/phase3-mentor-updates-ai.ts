/**
 * English (`en`) slice: phase3-mentor-updates-ai
 */

export const enMentorUpdatesAi = {
  mentor: {
    page: {
      unavailableTitle: 'Service Temporarily Unavailable',
      unavailableMessage:
        'We could not load your AI Career Mentor right now. Please try again in a moment.',
      tryAgain: 'Try Again',
      signOut: 'Sign Out',
    },
    chat: {
      srTitle: 'AI Career Mentor',
      context: {
        focusRoadmap: 'Focus Roadmap',
        topic: 'Topic',
        topicChatFallback: 'Topic Chat',
        topicChatsGroup: 'Topic Chats',
        general: 'General',
      },
      disabledBannerTitle: 'AI Mentor is currently disabled',
      disabledBannerBody:
        'Sending new messages and starting new conversations are temporarily turned off for your account. Your existing conversations and 90-day chat history remain readable.',
      newConversationHeading: 'New Conversation',
      startTopicChat: 'Start Current Topic Chat',
      startingTopicChat: 'Starting topic chat...',
      focusRoadmapChat: 'Focus Roadmap Chat',
      generalCareerChat: 'General Career Chat',
      starting: 'Starting...',
      conversationsHeading: 'Conversations',
      loadingConversationsAria: 'Loading conversations',
      retry: 'Retry',
      emptyConversations:
        'No conversations yet. Start a Focus Roadmap or General chat above to ask questions in Bangla, English, or Mixed language.',
      conversationsRegionAria: 'Mentor conversations',
      loading: 'Loading...',
      loadMore: 'Load more',
      openDrawerAria: 'Open conversations drawer',
      drawerAria: 'Conversations',
      drawerTitle: 'Mentor Conversations',
      closeDrawerAria: 'Close conversations drawer',
      sidebarAria: 'Mentor conversations sidebar',
      noFocusRoadmapTitle: 'No Focus Roadmap selected',
      openRoadmaps: 'Open Roadmaps',
      startGeneralChat: 'Start General Chat',
      threadSectionAria: 'Mentor chat thread',
      retentionNote: 'Messages retained up to 90 days',
      conversationLogAria: 'Mentor conversation',
      loadOlderMessages: 'Load older messages',
      loadingOlderMessages: 'Loading older messages...',
      loadingHistoryAria: 'Loading conversation history',
      retryLoadingHistory: 'Retry loading history',
      emptyThreadTitle: 'Ask your AI Career Mentor',
      emptyThreadBody:
        'Ask questions about your roadmap, technical topics, or learning path in Bangla, English, or Mixed language.',
      sessionRefreshedError:
        'Your session refreshed while sending. Tap Retry to safely complete this message.',
      composerLabel: 'Message AI Career Mentor',
      composerPlaceholder:
        'Ask about your roadmap or topic in Bangla, English, or Mixed...',
      composerDisabledPlaceholder:
        'AI Mentor is read-only while disabled for your account.',
      composerEmptyError: 'Write a question before sending.',
      composerOverLimitError: 'Messages must be {max} characters or fewer.',
      sendMessageAria: 'Send message',
      send: 'Send',
      loadingContextualAria: 'Loading contextual conversation',
      startTopicHeading: 'Start a Topic Conversation',
      startFocusHeading: 'Start a Focus Roadmap Conversation',
      startGeneralHeading: 'Start a General Career Conversation',
      startDefaultHeading: 'Start a Mentor Conversation',
      startTopicDescMore:
        'No matching chat for this topic was found in the currently loaded conversations. Load more conversations to keep searching, or start a topic-scoped conversation below.',
      startTopicDescEmpty:
        'No existing chat was found for this topic yet. Start a topic-scoped conversation below, or select a saved thread from Conversations.',
      startFocusDescMore:
        'No matching Focus Roadmap chat was found in the currently loaded conversations. Load more conversations to keep searching, or start one grounded in your active roadmap below.',
      startFocusDescEmpty:
        'No existing chat was found for your Focus Roadmap yet. Start one grounded in your active roadmap below, or select another saved thread.',
      startGeneralDescMore:
        'No matching General Career chat was found in the currently loaded conversations. Load more conversations to keep searching, or start one below.',
      startGeneralDescEmpty:
        'No existing chat was found for General Career yet. Start one below, or pick an existing thread from Conversations.',
      startDefaultDesc:
        'Get guidance grounded in your Focus Roadmap, current learning topic, or general technology career path.',
      loadMoreConversations: 'Load more conversations',
      loadingMoreConversations: 'Loading more conversations...',
      askCurrentTopic: 'Ask About Current Topic',
    },
    message: {
      userMessageAria: 'Your message',
      sending: 'Sending...',
      deliveryFailedFallback:
        'Message could not be delivered. Your message is saved.',
      retryIn: 'Retry in {seconds}s',
      retry: 'Retry',
      permanentFailedFallback:
        'Message could not be sent. Edit and send as a new message.',
      safetyMessageAria: 'AI Mentor safety support message',
      assistantMessageAria: 'AI Mentor response',
      safetyRegionAria: 'Support and care redirection',
      safetyHeading: 'Support & Care Resources (Non-Clinical Guidance)',
      learningClaimNote:
        'Recorded as conversation context only — complete a practice quiz to verify topic progress.',
    },
  },
  techUpdates: {
    page: {
      unavailableTitle: 'Service Temporarily Unavailable',
      unavailableMessage:
        'We could not load your Daily Technology Updates right now. Please try again in a moment.',
      tryAgain: 'Try Again',
      signOut: 'Sign Out',
    },
    view: {
      breadcrumbAria: 'Breadcrumb',
      title: 'Daily Technology Updates',
      subtitle:
        'Personalized daily tech updates aligned with your Focus Roadmap.',
      disabledSectionAria: 'Technology updates disabled notice',
      lockedHeading: 'Tech Updates Locked',
      lockedMeta: 'Premium feature · Disabled on your plan',
      lockedBody:
        'Get one verified, source-grounded technology update each day tailored to your Focus Roadmap, target role, and skills.',
      subscribeButton: 'Subscribe',
      subscribeNotice:
        'Subscription checkout is coming soon. Contact your administrator to enable early access for your account.',
      loadingSectionAria: 'Loading technology updates',
      loadingText: 'Loading your personalized technology updates...',
      errorSectionAria: 'Technology updates error',
      signIn: 'Sign In',
      tryAgain: 'Try Again',
      noImportantChangesFallback:
        'No important changes for your current learning path today.',
      temporarilyUnavailableFallback:
        'Technology updates are temporarily unavailable.',
      pendingAria: "Today's update generation pending",
      pendingTitle:
        "Today's technology update is scheduled for background generation",
      pendingBody:
        'Daily updates are prepared on an hourly timezone-aware schedule from verified external release notes and documentation. Any previously delivered updates remain available below.',
      noChangesAria: 'No important changes today',
      noChangesBody:
        "We checked today's ecosystem releases against your Focus Roadmap and skills and suppressed low-value noise.",
      unavailableAria: 'Technology updates temporarily unavailable',
      unavailableBody:
        'Fresh external source verification could not be completed for today. We never fabricate daily updates from stale model memory.',
      filterGroupAria: 'Filter technology updates',
      filterAll: 'All',
      filterHighRelevance: 'High Relevance',
      filterUnread: 'Unread',
      emptyAllAria: 'No delivered technology updates yet',
      emptyAllTitle: 'No delivered technology updates yet',
      emptyAllBody:
        'When a meaningful ecosystem release matches your Focus Roadmap and learning stage, it will appear here automatically.',
      emptyFilteredAria: 'No technology updates match the current filter',
      emptyFilteredTitle: 'No updates match this filter',
      emptyFilteredBody:
        'Clear the active filter to view all delivered technology updates.',
      clearFilters: 'Clear filters',
      deliveredListAria: 'Delivered technology updates',
      loadMore: 'Load more',
      closeDetailsAria: 'Close update details',
      refreshingDetails: 'Refreshing update details...',
      openSourceReference: 'Open Source Reference',
      close: 'Close',
    },
    releaseStatus: {
      released: 'Released',
      announced: 'Announced',
      planned: 'Planned',
      experimental: 'Experimental',
    },
    relevance: {
      high: 'High Relevance',
      medium: 'Medium Relevance',
      low: 'Low Relevance',
    },
    actionTiming: {
      act_now: 'Act Now',
      learn_later: 'Learn Later',
      awareness_only: 'Awareness Only',
    },
    card: {
      todaysUpdate: "Today's Update",
      read: 'Read',
      unread: 'Unread',
      whatChanged: 'What Changed',
      whyItMatters: 'Why It Matters to You',
      roadmapRelevancePrefix: 'Roadmap Relevance:',
      source: 'Source: {publisher}',
      fetched: 'Fetched {date}',
      officialReference: 'Official Reference',
      viewDetails: 'View Details',
      markAsRead: 'Mark as Read',
    },
  },
  ai: {
    loading: {
      fallbackError:
        "We couldn't generate this right now. Your information has been saved. Please try again.",
      statusQueued: 'Queued for processing...',
      statusPreparing: 'Preparing your personalized content...',
      statusSucceeded: 'Ready.',
      chipQueued: 'Queued',
      chipPreparing: 'Preparing',
      chipSucceeded: 'Completed',
      chipFailed: 'Needs retry',
      dataSavedReassurance: 'Your information has been saved.',
      retry: 'Retry',
      signIn: 'Sign in',
    },
    recommendation: {
      defaultSourceLabel: 'AI Recommendation',
      defaultDisclaimer:
        'AI learning guidance only — does not guarantee employment or silently edit locked roadmaps.',
      dismissedLabel: 'AI suggestion dismissed',
      restore: 'Restore',
      dismiss: 'Dismiss',
    },
    feedback: {
      rateQualityLabel: 'Rate quality:',
      rateAriaLabel: 'Rate this content',
      reportedBadge: 'Reported',
      reportIssueButton: 'Report issue',
      yourReviewHeading: 'Your review',
      editButton: 'Edit',
      yourReportHeading: 'Your report',
      ratingCommentLabel: 'Rating comment (optional)',
      ratingCommentPlaceholder:
        'Share optional feedback on usefulness or clarity...',
      commentOverLimit: 'Comment must be {max} characters or fewer.',
      saving: 'Saving...',
      updateRating: 'Update rating',
      submitRating: 'Submit rating',
      cancel: 'Cancel',
      reportModalTitle: 'Report content issue',
      reportModalDescription:
        'Select the primary reason for reporting this item. Reports from independent learners help identify content that needs review or regeneration.',
      reasonLegend: 'Reason for report',
      reasonGroupAria: 'Report reason',
      reasons: {
        incorrect: {
          label: 'Incorrect information',
          hint: 'Technical inaccuracy, wrong answer key, or invalid guidance.',
        },
        unclear: {
          label: 'Unclear or confusing',
          hint: 'Ambiguous wording, missing context, or hard-to-follow structure.',
        },
        unfair_scoring: {
          label: 'Unfair AI scoring',
          hint: 'Rubric evaluation missed valid Bangla, English, or Mixed reasoning.',
        },
        outdated: {
          label: 'Outdated content',
          hint: 'Deprecated API, superseded version, or stale ecosystem guidance.',
        },
        inappropriate: {
          label: 'Inappropriate content',
          hint: 'Unsafe, off-topic, or policy-violating material.',
        },
        other: {
          label: 'Other issue',
          hint: 'Any other quality or formatting problem.',
        },
      },
      additionalDetailsLabel: 'Additional details (optional)',
      additionalDetailsPlaceholder:
        'Describe what was inaccurate, unclear, or unfairly scored...',
      submitting: 'Submitting...',
      submitReport: 'Submit report',
      toastRatingSavedTitle: 'Rating saved',
      toastRatingSavedMessage: 'Your rating ({score}/5) has been recorded.',
      toastReportSubmittedTitle: 'Report submitted',
      toastReportSubmittedMessage:
        'Thank you. Your report has been received for review.',
      toastAlreadyReportedTitle: 'Already reported',
      toastAlreadyReportedMessage:
        'You have already submitted a report for this item.',
    },
    starRating: {
      defaultAriaLabel: 'Rate this content',
      starSingular: '{count} star',
      starPlural: '{count} stars',
    },
  },
} as const;
