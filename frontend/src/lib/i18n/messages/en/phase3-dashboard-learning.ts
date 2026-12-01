/**
 * English (`en`) slice: phase3-dashboard-learning
 */

export const enDashboardLearning = {
  dashboard: {
    loading: {
      page: 'Loading…',
      workspace: 'Loading workspace…',
    },
    breadcrumbAria: 'Breadcrumb',
    transientError: {
      title: 'Service Temporarily Unavailable',
      body: 'We could not load your workspace summary right now. Please try again in a moment.',
      tryAgain: 'Try Again',
    },
    suspended: {
      title: 'Your account is suspended',
      body: 'Learning features are currently disabled. You can still review your account or request permanent account deletion in Settings.',
    },
    experienceLevels: {
      beginner: 'Beginner',
      junior: 'Junior',
      mid: 'Mid-Level',
      senior: 'Senior',
      notSet: 'Not set',
    },
    profileBanner: {
      sectionAria: 'Profile completion progress',
      title: 'Complete your profile ({percentage}%)',
      stepsCount: '{completed} of {total} steps',
      progressAria: 'Profile completion',
      continueSetup: 'Continue setup',
    },
    kpi: {
      sectionAria: 'Workspace overview',
      welcome: {
        overline: 'GOOD DAY,',
        roleNotSet: 'Role not set',
        timezoneNotSet: 'Timezone not set',
      },
      profileStatus: {
        label: 'Profile Status',
        value: '{percentage}% Complete',
        readyBadge: 'Complete',
        pendingBadge: 'In Progress',
        viewProfile: 'View Profile',
        continueSetup: 'Continue Setup',
      },
      studyTarget: {
        label: 'Daily Study Target',
        hoursPerDaySingular: '{hours} hr / day',
        hoursPerDayPlural: '{hours} hrs / day',
        notSet: 'Not set',
        hoursPerWeek: '{hours} hrs / week',
        setSchedule: 'Set schedule in Career Goals',
        manage: 'Manage',
      },
      experience: {
        label: 'Experience & Track',
        professionNotSet: 'Profession not set',
        change: 'Change',
      },
    },
    modules: {
      sectionAria: 'Career intelligence and learning modules',
      heading: 'Career Intelligence & Learning Modules',
      readyBadge: 'Ready',
      pendingBadge: 'Unlocks after full onboarding',
      roadmap: {
        title: 'Learning Roadmap',
        description:
          'Personalized milestone sequencing built around your role, baseline skills, and weekly schedule.',
        primaryLabel: 'Review Profile',
        secondaryLabel: 'Schedule Settings',
      },
      dailyPractice: {
        title: 'Daily Practice & Quizzes',
        description:
          'Focused daily tasks and adaptive checkpoints paced to match your preferred study hours.',
        primaryLabel: 'Study Preferences',
        secondaryLabel: 'Update Skills',
      },
      aiMentor: {
        title: 'AI Career Mentor',
        description:
          'Targeted technical coaching and feedback anchored in your onboarding goals and evidence.',
        primaryLabel: 'Open AI Mentor',
      },
    },
    learning: {
      sectionAria: 'Today and active roadmaps',
      heroAria: "Focused roadmap and today's learning",
      todaysLearning: "Today's Learning",
      dayOfTotal: 'Day {dayNo} of {totalDays}',
      focusBadge: 'Focus',
      roadmapStatus: {
        locked: 'locked',
        draft: 'draft',
        archived: 'archived',
      },
      focusSwitchedNotice:
        '{roleName} is now your Focus Roadmap and its existing Daily Plan is active.',
      todayLoadErrorTitle: "Could not load Today's learning status",
      todayLoadErrorBody:
        "Today's learning summary is temporarily unavailable. Retry here or open Today directly.",
      readyDescription:
        "Study today's guided explanation, check key questions, and review curated documentation.",
      preparingTitle: "Preparing today's study guide",
      preparingBody:
        'Your next sequential topic is generating in the background. Open Today to monitor live readiness.',
      noDailyPlanTitle: 'Confirm daily hours to launch your Daily Plan',
      noDailyPlanBody:
        'Your Focus Roadmap is locked. Confirm your preferred daily study hours to schedule sequential learning days.',
      noFocusRoadmapTitle: 'Choose a Focus Roadmap',
      noFocusRoadmapBody:
        'Lock a career roadmap and set it as Focus to start daily sequential study units.',
      planCompletedTitle: 'Focus Daily Plan completed',
      planCompletedBody:
        'All scheduled days for this roadmap are complete. Review your schedule or switch Focus to another roadmap.',
      updatingToday: 'Updating Today...',
      retryToday: 'Retry Today',
      openToday: 'Open Today',
      createDailyPlan: 'Create Daily Plan',
      openRoadmaps: 'Open Roadmaps',
      continueToday: 'Continue Today',
      viewDailyPlan: 'View Daily Plan',
      otherRoadmapsAria: 'Other active roadmaps',
      otherActiveRoadmaps: 'Other Active Roadmaps',
      activeRoadmaps: 'Active Roadmaps',
      activeCount: '{count} / {max} active',
      viewAllRoadmaps: 'All',
      emptyRoadmapsBody:
        'No active roadmaps yet. Confirm a career goal to generate your first personalized roadmap.',
      setCareerGoal: 'Set Career Goal',
      noOtherRoadmapsBody:
        'No other active roadmaps yet. You can track up to 3 active roadmaps at once.',
      exploreCareerGoals: 'Explore Career Goals',
      setAsFocus: 'Set as Focus',
      reviewDraft: 'Review Draft',
      skillMasteryAria: 'Skill mastery summary',
      skillMasteryTitle: 'Skill Mastery ({level})',
      careerLevels: {
        junior: 'junior',
        mid: 'mid',
        senior: 'senior',
      },
      proficientCount: '{count} Proficient',
      practicingCount: '{count} Practicing',
      learningCount: '{count} Learning',
      weakAreaSingular: '{count} Weak Area',
      weakAreaPlural: '{count} Weak Areas',
      topicsCompletedSummary:
        '{completed} of {total} sequential roadmap topics completed across your practice quizzes.',
      viewProgress: 'View Progress',
    },
    techUpdates: {
      sectionAria: 'Daily technology update preview',
      heading: 'Daily Technology Intelligence',
      openLink: 'Open Tech Updates',
      loading: "Checking today's personalized technology update...",
      generationPending:
        "Today's personalized technology update is scheduled for background generation.",
      noChangesFallback:
        'No important changes for your current learning path today.',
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
    },
  },
  today: {
    breadcrumbAria: 'Breadcrumb',
    heading: "Today's Learning",
    dayOfTotal: 'Day {dayNo} of {totalDays}',
    askMentor: 'Ask Mentor',
    viewDailyPlan: 'View Daily Plan',
    openDailyPlan: 'Open Daily Plan',
    loadingAria: "Loading today's learning unit",
    transientError: {
      title: 'Service Temporarily Unavailable',
      body: "We could not load today's lesson right now. Please try again in a moment.",
      tryAgain: 'Try Again',
    },
    featureDisabled: {
      title: 'New topic content generation is temporarily paused',
      bodyWithMessage:
        '{message} You can still view your Daily Plan and any previously prepared topics.',
    },
    noFocusRoadmap: {
      title: 'Select a Focus Roadmap to start learning',
      body: 'Your Today experience is driven by your active Focus Roadmap. Lock a draft roadmap or choose an existing locked roadmap as your Focus to unlock sequential daily learning.',
      goToRoadmaps: 'Go to Roadmaps',
      manageCareerGoals: 'Manage Career Goals',
    },
    noDailyPlan: {
      title: 'Set your daily study hours to build your plan',
      body: 'Your Focus Roadmap is locked and ready. Confirm how many hours per day you can study to generate your sequential Daily Plan. Missed calendar days never skip content.',
      disabledAlert:
        'Daily Plan creation is temporarily disabled. Existing plans and roadmaps remain accessible.',
      confirmHoursCta: 'Confirm Hours & Create Daily Plan',
      viewFocusRoadmap: 'View Focus Roadmap',
    },
    planCompleted: {
      title: 'Daily Plan completed',
      body: "You have completed every sequential day in your current Focus Roadmap's Daily Plan. Review your completed schedule or switch Focus to another locked roadmap to keep progressing.",
      reviewDailyPlan: 'Review Daily Plan',
      switchFocusRoadmap: 'Switch Focus Roadmap',
    },
    preparing: {
      jobTitle: "Preparing today's topic study guide",
      tryAgain: 'Try Again',
      browseNote:
        'You can safely browse your Daily Plan or Roadmaps while this study unit finishes preparing.',
    },
    railAria: 'Practice quiz and verified learning resources',
    quizStatus: {
      generated: 'Quiz ready to start',
      started: 'Quiz in progress',
      submitted: 'Quiz submitted',
      ai_reviewed: 'Review completed',
      feedback_available: 'Feedback available',
      ready: 'Ready',
    },
    quiz: {
      heading: 'Daily Practice Quiz',
      pausedDescription:
        'Practice Quiz generation is currently paused. Your study guide and resources remain available.',
      activeDescription:
        'Submitting the practice quiz unlocks your next sequential Daily Plan day, and eligible answers contribute to level-scoped mastery evidence.',
      continueCta: 'Continue Practice Quiz',
      viewResultsCta: 'View Quiz Results',
      preparingCta: 'Preparing Quiz...',
      startCta: 'Start Practice Quiz',
      jobTitle: 'Preparing your topic Practice Quiz',
    },
    explanation: {
      sectionAria: 'Topic study explanation',
      subtitle: 'Guided concept overview & key takeaways',
      depthBadge: 'Depth: {depth}',
      depths: {
        basic: 'basic',
        foundational: 'foundational',
        working: 'working',
        intermediate: 'intermediate',
        deep: 'deep',
        advanced: 'advanced',
        junior: 'junior',
        mid: 'mid',
        senior: 'senior',
      },
      versionBadge: 'v{version}',
      emptyNotes: 'Study notes for this topic are being prepared.',
      keyQuestionsHeading: 'Key Questions to Check Your Understanding',
      keyQuestionsSubtitle:
        'Try answering each question before revealing the reference explanation.',
    },
    resources: {
      heading: 'Verified Learning Resources',
      subtitle: 'External attribution links',
      source: 'Source: {publisher}',
      verified: 'Verified {date}',
      opensInNewTab: '(opens in new tab)',
      types: {
        official_docs: 'Official Docs',
        release_notes: 'Release Notes',
        article: 'Article',
        standard: 'Standard',
        video: 'Video',
        other: 'Resource',
      },
    },
  },
  dailyPlan: {
    breadcrumbAria: 'Breadcrumb',
    subtitle:
      'Sequential learning days paced to your available hours. Missed calendar days never skip topics or rewrite history.',
    rebuildPlan: 'Rebuild Plan',
    todaysLearning: "Today's Learning",
    roadmapTabsAria: 'Select locked roadmap Daily Plan',
    focusBadge: 'Focus',
    dismissBannerAria: 'Dismiss status banner',
    loadingAria: 'Loading daily plan',
    tryAgain: 'Try Again',
    transientError: {
      title: 'Service Temporarily Unavailable',
      body: 'We could not load your daily plan right now. Please try again in a moment.',
      tryAgain: 'Try Again',
    },
    disabledAlert: {
      title: 'Plan creation & rebuild paused',
      body: 'Daily Plan changes are temporarily disabled. Your existing sequential plan remains viewable in read-only mode.',
    },
    banners: {
      focusUpdated:
        "Focus Roadmap updated. You can now open Today's Learning to study this plan.",
      planCreated:
        'Daily Plan created at {hours} hrs/day ({days} sequential days).',
      planRebuilt:
        'Daily Plan rebuilt at {hours} hrs/day. Completed days and any in-progress quiz remain preserved.',
    },
    noFocusRoadmap: {
      title: 'No Focus Roadmap selected yet',
      body: 'Lock a career roadmap and set it as your Focus Roadmap to build and track a sequential Daily Plan.',
      openRoadmaps: 'Open Roadmaps',
    },
    noDailyPlan: {
      title: 'No Daily Plan created yet',
      body: 'Confirm your daily study hours to convert this locked roadmap into a sequential Day 1..N schedule.',
      createCta: 'Create Daily Plan',
      backToRoadmaps: 'Back to Roadmaps',
    },
    metadataError: {
      title: 'Could not load locked roadmap details',
      bodyWithMessage:
        '{message} Retry loading your roadmaps to create a Daily Plan.',
      retryCta: 'Retry Roadmap Load',
    },
    refreshError: {
      title: 'Could not refresh full pagination',
      bodyWithMessage: '{message} Your updated Daily Plan is shown below.',
      retryCta: 'Retry Refresh',
    },
    summary: {
      sectionAria: 'Daily Plan summary',
      dailyPace: 'Daily Pace',
      hoursPerDay: '{hours} hrs / day',
      roadmapVersion: 'Roadmap v{version}',
      roadmapVersionFocused: 'Roadmap v{version} · Focused Roadmap',
      sequentialProgress: 'Sequential Progress',
      daysProgress: '{completed} / {total} days',
      progressAria: 'Daily Plan completion',
      currentDay: 'Current Day',
      dayNumber: 'Day {dayNo}',
      allDaysComplete: 'All days complete',
      drivesToday: 'Drives your Today view',
      nonFocusPlan: 'Non-Focus roadmap plan',
    },
    timelineAria: 'Sequential learning days',
    actions: {
      studyDay: 'Study Day {dayNo}',
      switchingFocus: 'Switching focus...',
      setAsFocusToStudy: 'Set as Focus to Study',
      viewMastery: 'View Mastery',
      loadingMoreDays: 'Loading more days...',
      loadMoreDays: 'Load more days',
    },
    taskCard: {
      dayBadge: 'Day {dayNo}',
      todayBadge: 'Today',
      currentDayBadge: 'Current Day',
      effortHours: '{hours}h',
      locked: 'Locked',
      unlockHint: 'Complete Day {dayNo} to unlock',
      status: {
        completed: 'Completed',
        in_progress: 'In Progress',
        pending: 'Upcoming',
      },
      levels: {
        junior: 'Junior',
        mid: 'Mid-Level',
        senior: 'Senior',
      },
    },
    hoursModal: {
      createTitle: 'Confirm Daily Learning Hours',
      rebuildTitle: 'Rebuild Daily Plan',
      createDescription:
        'Choose how many hours per day you can study. Your confirmed hours will also be saved to your profile.',
      createDescriptionWithTitle:
        'Choose how many hours per day you can study for {roadmapTitle}. Your confirmed hours will also be saved to your profile.',
      rebuildDescription:
        'Update your daily study pace. Only future pending days will be re-sequenced.',
      rebuildDescriptionWithTitle:
        'Update your daily study pace for {roadmapTitle}. Only future pending days will be re-sequenced.',
      rebuildNotice:
        'Rebuilding never changes your locked roadmap, completed days, or any day with an in-progress quiz.',
      quickSelect: 'Quick select',
      presetsAria: 'Daily learning hours presets',
      presetHours: '{hours}h',
      hoursInputLabel: 'Hours per day (0.5 – 12, step 0.5)',
      decreaseAria: 'Decrease daily hours by 0.5',
      increaseAria: 'Increase daily hours by 0.5',
      hoursPlaceholder: 'e.g. 2',
      weeklyHint:
        'Approx. {hours} hours / week across sequential learning days (missed calendar days never skip content).',
      emptyHint:
        'Select a preset or enter your available hours per day (0.5 to 12 in 0.5 steps).',
      validationRange:
        'Enter daily study hours between 0.5 and 12 in 0.5-hour increments.',
      validationMissingPlanId: 'Missing Daily Plan identifier for rebuild.',
      creatingPlan: 'Creating plan...',
      rebuildingPlan: 'Rebuilding plan...',
      retryInSeconds: 'Retry in {seconds}s',
      createSubmit: 'Create Daily Plan',
      rebuildSubmit: 'Save & Rebuild Plan',
    },
  },
} as const;
