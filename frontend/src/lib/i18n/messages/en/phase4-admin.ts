/**
 * English (`en`) slice: phase4-admin
 */

export const enAdmin = {
  admin: {
    common: {
      retry: 'Retry',
      cancel: 'Cancel',
      on: 'ON',
      off: 'OFF',
      enabled: 'Enabled',
      disabled: 'Disabled',
      inherit: 'Inherit',
    },
    status: {
      active: 'Active',
      suspended: 'Suspended',
    },
    layout: {
      unavailableTitle: 'Admin Console Temporarily Unavailable',
      unavailableBody:
        'We could not verify administrator privileges right now. Please try again in a moment.',
      tryAgain: 'Try Again',
      signOut: 'Sign Out',
      accessDeniedCode: '403 Access Denied',
      accessDeniedTitle: 'Administrator access required',
      suspendedDeniedBody:
        'Suspended accounts cannot access the Admin Console. You can still manage account settings or request account deletion.',
      nonAdminDeniedBody:
        'Your account does not have active platform administrator privileges. This area is restricted to server-verified administrators.',
      goToAccountSettings: 'Go to Account Settings',
      backToDashboard: 'Back to Dashboard',
    },
    featureLabels: {
      roadmap_generator: {
        label: 'Roadmap Generator',
        description:
          'Generate, revise, and propose merges for personalized career roadmaps.',
      },
      daily_plan: {
        label: 'Daily Plan',
        description: 'Create, rebuild, and prepare sequential Daily Plans.',
      },
      quiz_practice: {
        label: 'Quiz Practice',
        description: 'Generate and submit topic quizzes (MCQ + free-response).',
      },
      ai_practice_review: {
        label: 'AI Practice Review',
        description:
          'Automated formative rubric review for submitted short free-response answers.',
      },
      progress_tracking: {
        label: 'Progress Tracking',
        description:
          'Record learning evidence and career-level skill state transitions.',
      },
      ai_mentor: {
        label: 'AI Mentor',
        description: 'Contextual career mentorship chat sessions.',
      },
      technology_update: {
        label: 'Daily Technology Updates',
        description:
          'Personalized daily technology intelligence (OFF by default per user until enabled).',
      },
    },
    table: {
      emptyTitle: 'No matching records',
      emptyDescription: 'Adjust your filters or date range to see results.',
      clearFilters: 'Clear filters',
      refreshing: 'Refreshing results…',
      previous: 'Previous',
      next: 'Next',
      pageLabel: 'Page {page}',
    },
    usage: {
      title: 'Admin Dashboard',
      subtitle:
        'Monitor platform usage and AI cost telemetry. Private learner content is excluded.',
      retentionNotice: {
        lead: 'Retained data window:',
        beforeDays: 'AI operational logs are retained for up to',
        days: '30 days',
        afterDays:
          '. Requests older than the active retention window are purged and do not appear in historical AI totals or series buckets.',
      },
      aggregateHeading: 'Aggregate Usage',
      inclusiveRange: 'Inclusive UTC range: {from} to {to}',
      filters: {
        range: 'Range',
        fromUtc: 'From (UTC)',
        toUtc: 'To (UTC)',
        groupBy: 'Group by',
        applyRange: 'Apply Range',
      },
      presets: {
        last7Days: 'Last 7 Days',
        last14Days: 'Last 14 Days',
        last30Days: 'Last 30 Days',
        thisMonth: 'This Month',
        last90Days: 'Last 90 Days',
        custom: 'Custom',
      },
      groupByOptions: {
        day: 'Day (UTC)',
        feature: 'Feature',
        provider: 'Provider',
      },
      validation: {
        invalidStartDate: 'Enter a valid UTC start date (YYYY-MM-DD).',
        invalidEndDate: 'Enter a valid UTC end date (YYYY-MM-DD).',
        startAfterEnd: 'Start date (from) must be on or before end date (to).',
        rangeTooLong:
          'Date range cannot exceed {maxDays} inclusive UTC days.',
      },
      retryUsage: 'Retry usage',
      metrics: {
        inSelectedRange: 'In selected UTC range',
        totalUsers: {
          label: 'Total Users',
          helper: '{count} active in last 7 days',
        },
        roadmapsLocked: {
          label: 'Roadmaps Locked',
        },
        quizzesSubmitted: {
          label: 'Quizzes Submitted',
        },
        mentorMessages: {
          label: 'Mentor Messages (Count)',
          helper: 'Aggregate count only — content excluded',
        },
        techUpdatesGenerated: {
          label: 'Tech Updates Generated',
        },
        aiRequests: {
          label: 'AI Requests',
          helper: '{failures} failures · {fallbacks} fallbacks',
        },
        aiUsageUnits: {
          label: 'AI Usage Units',
          helper: '{input} in · {output} out',
        },
        estimatedAiCost: {
          label: 'Estimated AI Cost',
          helper: 'Within 30-day retained log window',
        },
      },
      series: {
        heading: 'AI Request Series ({groupBy})',
        groupByLabels: {
          day: 'day',
          feature: 'feature',
          provider: 'provider',
        },
        bucketSingular: '{count} bucket',
        bucketPlural: '{count} buckets',
        bucketMeta: '{requests} req · {cost}',
      },
      table: {
        regionLabel: 'AI usage series breakdown table',
        colFeature: 'Feature',
        colProvider: 'Provider',
        colUtcDate: 'UTC Date',
        colRequests: 'Requests',
        colFailures: 'Failures',
        colFallbacks: 'Fallbacks',
        colInputUnits: 'Input Units',
        colOutputUnits: 'Output Units',
        colEstCostUsd: 'Est. Cost (USD)',
        emptyTitle: 'No usage buckets in range',
        emptyDescription:
          'Zero usage counts are valid for the selected range or dimension.',
      },
    },
    users: {
      title: 'Platform Users',
      subtitle:
        'Search user accounts, inspect aggregate activity and effective feature access, or suspend/reactivate accounts with a mandatory audit reason.',
      toast: {
        suspended: 'Account {contact} has been suspended.',
        reactivated: 'Account {contact} has been reactivated.',
      },
      filters: {
        searchLabel: 'Search by email, phone, or User UUID',
        searchPlaceholder: 'Search contact fragment or UUID…',
        statusLabel: 'Account Status',
        statusAll: 'All statuses',
        searchButton: 'Search',
      },
      table: {
        regionLabel: 'Admin users table',
        colContact: 'Contact',
        colStatus: 'Status',
        colRoadmaps: 'Roadmaps',
        colTechUpdates: 'Tech Updates',
        colCreatedUtc: 'Created (UTC)',
        colLastActiveUtc: 'Last Active (UTC)',
        colActions: 'Actions',
        inspectAria: 'Inspect {contact}',
        inspectTitle: 'Inspect user',
        emptyTitle: 'No users matched your filters',
        emptyDescription:
          'Try a different search fragment or clear active filters.',
      },
    },
    userDrawer: {
      title: 'User Account Detail',
      closeAria: 'Close user detail drawer',
      fields: {
        email: 'Email',
        phone: 'Phone',
        created: 'Created',
        lastActive: 'Last Active',
      },
      counts: {
        heading: 'Aggregate Activity Counts',
        privacyNote: 'Counts only — private content excluded',
        roadmaps: 'Roadmaps',
        quizzesSubmitted: 'Quizzes Submitted',
        mentorMessages: 'Mentor Messages (Count)',
        aiRequests: 'AI Requests',
      },
      features: {
        heading: 'Effective Feature Access',
        regionLabel: 'User effective feature access table',
        colFeature: 'Feature',
        colGlobal: 'Global',
        colUserOverride: 'User Override',
        colEffective: 'Effective',
      },
      manageOverridesLink: 'Manage Feature Overrides',
      suspendUser: 'Suspend User',
      reactivateUser: 'Reactivate User',
    },
    statusModal: {
      suspendTitle: 'Suspend User Account',
      reactivateTitle: 'Reactivate User Account',
      targetAccount: 'Target account: {contact} ({shortId}…)',
      suspendWarning:
        'Suspension blocks all normal learning and AI features regardless of feature overrides. Existing learner data remains preserved and the user retains access to account deletion.',
      reactivateInfo:
        'Reactivating restores access to all preserved roadmaps, Daily Plans, and learning progress subject to current global and per-user feature controls.',
      reasonLabel: 'Mandatory Audit Reason',
      characterCount: '{current} / {max}',
      suspendPlaceholder:
        'Describe the policy reason for suspending this account (3–300 characters)…',
      reactivatePlaceholder:
        'Describe the reason for reactivating this account (3–300 characters)…',
      reasonHint:
        'Recorded in the immutable admin audit log (3–300 characters required).',
      confirmSuspend: 'Confirm Suspend',
      confirmReactivate: 'Confirm Reactivate',
      validation: {
        controlChars: 'Reason contains unsupported control characters.',
        lengthRange: 'Reason must be between {min} and {max} characters.',
      },
    },
    features: {
      title: 'Feature Access Controls',
      subtitle:
        'Manage global feature availability and per-user feature overrides. All changes are verified server-side and recorded in the immutable audit log.',
      globalOn: 'Global ON',
      globalOff: 'Global OFF',
      toastGlobalEnabled: '{feature} is now globally enabled.',
      toastGlobalDisabled: '{feature} is now globally disabled.',
      formula: {
        expression:
          'Account Active ∧ Global Enabled ∧ (User Override ?? Default) = Effective Access',
        beforeOff: 'defaults to',
        afterOff:
          'per user until enabled. Disabling any feature blocks new generation only and never deletes existing learner roadmaps, plans, or progress.',
      },
      globalMatrix: {
        heading: 'Global Feature Matrix',
        subtitle:
          'Global switches apply immediately to all users. A globally disabled feature cannot be overridden by a per-user enable.',
        retryFeatures: 'Retry features',
        updatedAt: 'Updated {timestamp}',
      },
      overrides: {
        heading: 'Per-User Feature Overrides',
        subtitle:
          'Search a user account to enable, disable, or inherit individual feature access (including enabling Daily Technology Updates per user).',
        searchLabel: 'Find user (email, phone fragment, or UUID)',
        searchPlaceholder: 'Type email, phone fragment, or UUID…',
        searchingAria: 'Searching users',
        clearSearchAria: 'Clear user search',
        noUsersFound:
          'No matching users found. Try another contact fragment or UUID.',
        matchingUsersAria: 'Matching users',
        selectedBadge: 'Selected',
        selectPrompt:
          'Search and select a user above to inspect and manage their per-user feature overrides.',
        retryUser: 'Retry user',
        changeUser: 'Change user',
        suspendedBefore: 'This account is',
        suspendedEmphasis: 'suspended',
        suspendedAfter:
          '. System suspension overrides all feature permissions — effective access remains OFF until the account is reactivated.',
        tableRegionLabel: 'Per-user feature overrides table',
        colFeature: 'Feature',
        colGlobal: 'Global',
        colUserOverride: 'User Override',
        colEffectiveAccess: 'Effective Access',
        defaultOff: 'default OFF',
        defaultOn: 'default ON',
        overrideGroupAria: '{feature} override',
        effectiveOn: 'Effective ON',
        effectiveOff: 'Effective OFF',
        stateInheritDefault: 'Inherit default',
        toastUpdated: 'Updated {feature} override to {state}.',
      },
    },
    auditLogs: {
      title: 'Admin Audit Logs',
      subtitle:
        'Immutable, append-only record of every administrative status and feature-control write.',
      filters: {
        actionLabel: 'Action',
        actionPlaceholder: 'e.g. user.suspend',
        actorLabel: 'Actor UUID',
        actorPlaceholder: 'Admin UUID',
        targetLabel: 'Target User UUID',
        targetPlaceholder: 'Target user UUID',
        fromLabel: 'Audit From (UTC)',
        fromPlaceholder: 'Start date',
        toLabel: 'Audit To (UTC)',
        toPlaceholder: 'End date',
        filterButton: 'Filter',
      },
      validation: {
        invalidActorUuid: 'Actor ID must be a valid UUID.',
        invalidTargetUuid: 'Target User ID must be a valid UUID.',
        startAfterEnd:
          'Audit log start date must be on or before end date.',
      },
      retryAuditLogs: 'Retry audit logs',
      diff: {
        none: 'none',
        inherit: 'inherit',
        recorded: 'recorded',
      },
      table: {
        regionLabel: 'Admin audit logs table',
        colTimestampUtc: 'Timestamp (UTC)',
        colAction: 'Action',
        colActor: 'Actor',
        colTarget: 'Target',
        colBeforeAfter: 'Before → After',
        colRequestId: 'Request ID',
        emptyTitle: 'No matching audit activity',
        emptyDescription:
          'No administrative audit records matched the current filters.',
      },
    },
  },
} as const;
