/**
 * Phase 3 Cluster A bilingual message catalogs:
 * - `dashboard` (Dashboard page, loading states, learning strip, tech updates preview)
 * - `today` (Today page, TodayView, AIExplanationCard, LearningResourceCard)
 * - `dailyPlan` (Daily Plan page, DailyPlanView, DailyTaskCard, HoursPromptModal)
 *
 * Quality Rules:
 * - Natural, idiomatic standard Bengali script (প্রমিত বাংলা) — zero Banglish.
 * - Every leaf string in `bnDashboardLearning` contains Bengali Unicode (`/[\u0980-\u09ff]/`).
 * - Preserves `R11`/`R35` non-guarantee boundaries (never uses "Job Ready" / "চাকরির জন্য প্রস্তুত").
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

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };

export const bnDashboardLearning = {
  dashboard: {
    loading: {
      page: 'লোড হচ্ছে…',
      workspace: 'ওয়ার্কস্পেস লোড হচ্ছে…',
    },
    breadcrumbAria: 'ব্রেডক্রাম্ব নেভিগেশন',
    transientError: {
      title: 'সেবা সাময়িকভাবে পাওয়া যাচ্ছে না',
      body: 'এই মুহূর্তে আপনার ওয়ার্কস্পেসের সারসংক্ষেপ লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
    },
    suspended: {
      title: 'আপনার অ্যাকাউন্টটি স্থগিত করা হয়েছে',
      body: 'পড়াশোনার ফিচারগুলো বর্তমানে বন্ধ রয়েছে। তবে আপনি এখনো সেটিংস থেকে আপনার অ্যাকাউন্ট পর্যালোচনা করতে অথবা স্থায়ীভাবে অ্যাকাউন্ট মুছে ফেলার অনুরোধ করতে পারবেন।',
    },
    experienceLevels: {
      beginner: 'নতুন শিক্ষার্থী',
      junior: 'জুনিয়র',
      mid: 'মিড-লেভেল',
      senior: 'সিনিয়র',
      notSet: 'নির্ধারিত নয়',
    },
    profileBanner: {
      sectionAria: 'প্রোফাইল সম্পন্নতার অগ্রগতি',
      title: 'আপনার প্রোফাইল সম্পূর্ণ করুন ({percentage}%)',
      stepsCount: '{total}টি ধাপের মধ্যে {completed}টি সম্পন্ন',
      progressAria: 'প্রোফাইল সম্পন্নতা',
      continueSetup: 'সেটআপ চালিয়ে যান',
    },
    kpi: {
      sectionAria: 'ওয়ার্কস্পেস সারসংক্ষেপ',
      welcome: {
        overline: 'শুভ দিন,',
        roleNotSet: 'পেশা নির্ধারিত নয়',
        timezoneNotSet: 'টাইমজোন নির্ধারিত নয়',
      },
      profileStatus: {
        label: 'প্রোফাইলের অবস্থা',
        value: '{percentage}% সম্পন্ন',
        readyBadge: 'সম্পন্ন',
        pendingBadge: 'চলমান',
        viewProfile: 'প্রোফাইল দেখুন',
        continueSetup: 'সেটআপ চালিয়ে যান',
      },
      studyTarget: {
        label: 'দৈনিক পড়াশোনার লক্ষ্য',
        hoursPerDaySingular: '{hours} ঘণ্টা / দিন',
        hoursPerDayPlural: '{hours} ঘণ্টা / দিন',
        notSet: 'নির্ধারিত নয়',
        hoursPerWeek: '{hours} ঘণ্টা / সপ্তাহ',
        setSchedule: 'ক্যারিয়ার লক্ষ্যে সময়সূচি নির্ধারণ করুন',
        manage: 'পরিচালনা করুন',
      },
      experience: {
        label: 'অভিজ্ঞতা ও ট্র্যাক',
        professionNotSet: 'পেশা নির্ধারিত নয়',
        change: 'পরিবর্তন করুন',
      },
    },
    modules: {
      sectionAria: 'ক্যারিয়ার দিকনির্দেশনা ও শিক্ষণ মডিউল',
      heading: 'ক্যারিয়ার দিকনির্দেশনা ও শিক্ষণ মডিউল',
      readyBadge: 'প্রস্তুত',
      pendingBadge: 'সম্পূর্ণ অনবোর্ডিং শেষে চালু হবে',
      roadmap: {
        title: 'শিক্ষণ রোডম্যাপ',
        description:
          'আপনার পেশা, বর্তমান দক্ষতা ও সাপ্তাহিক সময়সূচি অনুযায়ী সাজানো ব্যক্তিগত মাইলফলক ক্রম।',
        primaryLabel: 'প্রোফাইল পর্যালোচনা করুন',
        secondaryLabel: 'সময়সূচি সেটিংস',
      },
      dailyPractice: {
        title: 'দৈনিক অনুশীলন ও কুইজ',
        description:
          'আপনার নির্ধারিত পড়াশোনার সময়ের সাথে মানানসই দৈনিক পাঠ ও অভিযোজিত মূল্যায়ন ধাপ।',
        primaryLabel: 'পড়াশোনার পছন্দসমূহ',
        secondaryLabel: 'দক্ষতা হালনাগাদ করুন',
      },
      aiMentor: {
        title: 'এআই ক্যারিয়ার মেন্টর',
        description:
          'আপনার অনবোর্ডিং লক্ষ্য ও অর্জিত প্রমাণের ভিত্তিতে সুনির্দিষ্ট প্রযুক্তিগত কোচিং ও ফিডব্যাক।',
        primaryLabel: 'এআই মেন্টর খুলুন',
      },
    },
    learning: {
      sectionAria: 'আজকের পড়াশোনা ও সক্রিয় রোডম্যাপসমূহ',
      heroAria: 'ফোকাস রোডম্যাপ ও আজকের পড়াশোনা',
      todaysLearning: 'আজকের পড়াশোনা',
      dayOfTotal: '{totalDays} দিনের মধ্যে দিন {dayNo}',
      focusBadge: 'ফোকাস',
      roadmapStatus: {
        locked: 'লক করা',
        draft: 'খসড়া',
        archived: 'আর্কাইভ করা',
      },
      focusSwitchedNotice:
        '{roleName} এখন আপনার ফোকাস রোডম্যাপ এবং এর বিদ্যমান দৈনিক পরিকল্পনা সক্রিয় হয়েছে।',
      todayLoadErrorTitle: 'আজকের পড়াশোনার অবস্থা লোড করা যায়নি',
      todayLoadErrorBody:
        'আজকের পড়াশোনার সারসংক্ষেপ সাময়িকভাবে পাওয়া যাচ্ছে না। এখান থেকে আবার চেষ্টা করুন অথবা সরাসরি আজকের পড়াশোনা পৃষ্ঠায় যান।',
      readyDescription:
        'আজকের ব্যাখ্যা পড়ুন, মূল প্রশ্নগুলো যাচাই করুন এবং নির্বাচিত ডকুমেন্টেশন পর্যালোচনা করুন।',
      preparingTitle: 'আজকের পাঠ্য সহায়িকা প্রস্তুত হচ্ছে',
      preparingBody:
        'আপনার পরবর্তী ধারাবাহিক টপিকটি ব্যাকগ্রাউন্ডে তৈরি হচ্ছে। সরাসরি প্রস্তুতি দেখতে আজকের পড়াশোনা খুলুন।',
      noDailyPlanTitle: 'দৈনিক পরিকল্পনা শুরু করতে দৈনিক সময় নিশ্চিত করুন',
      noDailyPlanBody:
        'আপনার ফোকাস রোডম্যাপ লক করা হয়েছে। ধারাবাহিক শিক্ষণ দিন সাজাতে আপনার দৈনিক পড়াশোনার সময় নিশ্চিত করুন।',
      noFocusRoadmapTitle: 'একটি ফোকাস রোডম্যাপ নির্বাচন করুন',
      noFocusRoadmapBody:
        'দৈনিক ধারাবাহিক পাঠ শুরু করতে একটি ক্যারিয়ার রোডম্যাপ লক করে ফোকাস হিসেবে নির্ধারণ করুন।',
      planCompletedTitle: 'ফোকাস দৈনিক পরিকল্পনা সম্পন্ন হয়েছে',
      planCompletedBody:
        'এই রোডম্যাপের নির্ধারিত সকল দিন সম্পন্ন হয়েছে। আপনার সময়সূচি পর্যালোচনা করুন অথবা অন্য কোনো রোডম্যাপকে ফোকাস হিসেবে নির্বাচন করুন।',
      updatingToday: 'আজকের পাঠ হালনাগাদ হচ্ছে...',
      retryToday: 'আবার চেষ্টা করুন',
      openToday: 'আজকের পাঠ খুলুন',
      createDailyPlan: 'দৈনিক পরিকল্পনা তৈরি করুন',
      openRoadmaps: 'রোডম্যাপ খুলুন',
      continueToday: 'আজকের পড়া চালিয়ে যান',
      viewDailyPlan: 'দৈনিক পরিকল্পনা দেখুন',
      otherRoadmapsAria: 'অন্যান্য সক্রিয় রোডম্যাপসমূহ',
      otherActiveRoadmaps: 'অন্যান্য সক্রিয় রোডম্যাপ',
      activeRoadmaps: 'সক্রিয় রোডম্যাপ',
      activeCount: '{count} / {max} সক্রিয়',
      viewAllRoadmaps: 'সব দেখুন',
      emptyRoadmapsBody:
        'এখনো কোনো সক্রিয় রোডম্যাপ নেই। আপনার প্রথম ব্যক্তিগত রোডম্যাপ তৈরি করতে একটি ক্যারিয়ার লক্ষ্য নিশ্চিত করুন।',
      setCareerGoal: 'ক্যারিয়ার লক্ষ্য নির্ধারণ করুন',
      noOtherRoadmapsBody:
        'অন্য কোনো সক্রিয় রোডম্যাপ এখনো নেই। আপনি একসাথে সর্বোচ্চ ৩টি সক্রিয় রোডম্যাপ অনুসরণ করতে পারবেন।',
      exploreCareerGoals: 'ক্যারিয়ার লক্ষ্য দেখুন',
      setAsFocus: 'ফোকাস হিসেবে নির্ধারণ করুন',
      reviewDraft: 'খসড়া পর্যালোচনা করুন',
      skillMasteryAria: 'দক্ষতার পারদর্শিতা সারসংক্ষেপ',
      skillMasteryTitle: 'দক্ষতার পারদর্শিতা ({level})',
      careerLevels: {
        junior: 'জুনিয়র',
        mid: 'মিড',
        senior: 'সিনিয়র',
      },
      proficientCount: '{count}টি দক্ষ',
      practicingCount: '{count}টি অনুশীলনরত',
      learningCount: '{count}টি শিখছেন',
      weakAreaSingular: '{count}টি দুর্বল ক্ষেত্র',
      weakAreaPlural: '{count}টি দুর্বল ক্ষেত্র',
      topicsCompletedSummary:
        'অনুশীলন কুইজের মাধ্যমে {total}টি ধারাবাহিক রোডম্যাপ টপিকের মধ্যে {completed}টি সম্পন্ন হয়েছে।',
      viewProgress: 'অগ্রগতি দেখুন',
    },
    techUpdates: {
      sectionAria: 'দৈনিক প্রযুক্তি আপডেটের সংক্ষিপ্ত বিবরণ',
      heading: 'দৈনিক প্রযুক্তি আপডেট',
      openLink: 'প্রযুক্তি আপডেট খুলুন',
      loading: 'আজকের ব্যক্তিগত প্রযুক্তি আপডেট যাচাই করা হচ্ছে...',
      generationPending:
        'আজকের ব্যক্তিগত প্রযুক্তি আপডেটটি ব্যাকগ্রাউন্ডে তৈরির জন্য নির্ধারিত রয়েছে।',
      noChangesFallback:
        'আপনার বর্তমান শিক্ষণ পথের জন্য আজ গুরুত্বপূর্ণ কোনো পরিবর্তন নেই।',
      releaseStatus: {
        released: 'প্রকাশিত',
        announced: 'ঘোষিত',
        planned: 'পরিকল্পিত',
        experimental: 'পরীক্ষামূলক',
      },
      relevance: {
        high: 'উচ্চ প্রাসঙ্গিকতা',
        medium: 'মাঝারি প্রাসঙ্গিকতা',
        low: 'কম প্রাসঙ্গিকতা',
      },
      actionTiming: {
        act_now: 'এখনই পদক্ষেপ নিন',
        learn_later: 'পরে শিখুন',
        awareness_only: 'শুধু অবগতির জন্য',
      },
    },
  },
  today: {
    breadcrumbAria: 'ব্রেডক্রাম্ব নেভিগেশন',
    heading: 'আজকের পড়াশোনা',
    dayOfTotal: '{totalDays} দিনের মধ্যে দিন {dayNo}',
    askMentor: 'মেন্টরকে জিজ্ঞাসা করুন',
    viewDailyPlan: 'দৈনিক পরিকল্পনা দেখুন',
    openDailyPlan: 'দৈনিক পরিকল্পনা খুলুন',
    loadingAria: 'আজকের পাঠ্য ইউনিট লোড হচ্ছে',
    transientError: {
      title: 'সেবা সাময়িকভাবে পাওয়া যাচ্ছে না',
      body: 'এই মুহূর্তে আজকের পাঠ লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
    },
    featureDisabled: {
      title: 'নতুন টপিক কনটেন্ট তৈরি সাময়িকভাবে বন্ধ রয়েছে',
      bodyWithMessage:
        '{message} আপনি এখনো আপনার দৈনিক পরিকল্পনা এবং পূর্বে প্রস্তুত করা টপিকগুলো দেখতে পারবেন।',
    },
    noFocusRoadmap: {
      title: 'পড়াশোনা শুরু করতে একটি ফোকাস রোডম্যাপ নির্বাচন করুন',
      body: 'আপনার আজকের পড়াশোনা সক্রিয় ফোকাস রোডম্যাপের ওপর ভিত্তি করে পরিচালিত হয়। ধারাবাহিক দৈনিক পাঠ চালু করতে একটি খসড়া রোডম্যাপ লক করুন অথবা বিদ্যমান লক করা রোডম্যাপকে ফোকাস হিসেবে বেছে নিন।',
      goToRoadmaps: 'রোডম্যাপে যান',
      manageCareerGoals: 'ক্যারিয়ার লক্ষ্য পরিচালনা করুন',
    },
    noDailyPlan: {
      title: 'পরিকল্পনা তৈরি করতে দৈনিক পড়াশোনার সময় নির্ধারণ করুন',
      body: 'আপনার ফোকাস রোডম্যাপ লক ও প্রস্তুত আছে। ধারাবাহিক দৈনিক পরিকল্পনা তৈরি করতে প্রতিদিন কত ঘণ্টা পড়তে পারবেন তা নিশ্চিত করুন। কোনো দিন বাদ পড়লেও কোনো পাঠ হারিয়ে যায় না।',
      disabledAlert:
        'দৈনিক পরিকল্পনা তৈরি সাময়িকভাবে বন্ধ রয়েছে। বিদ্যমান পরিকল্পনা ও রোডম্যাপগুলো আগের মতোই দেখা যাবে।',
      confirmHoursCta: 'সময় নিশ্চিত করে দৈনিক পরিকল্পনা তৈরি করুন',
      viewFocusRoadmap: 'ফোকাস রোডম্যাপ দেখুন',
    },
    planCompleted: {
      title: 'দৈনিক পরিকল্পনা সম্পন্ন হয়েছে',
      body: 'আপনি আপনার বর্তমান ফোকাস রোডম্যাপের দৈনিক পরিকল্পনার প্রতিটি ধারাবাহিক দিন সম্পন্ন করেছেন। সম্পন্নকৃত সময়সূচি পর্যালোচনা করুন অথবা এগিয়ে যেতে অন্য একটি লক করা রোডম্যাপকে ফোকাস করুন।',
      reviewDailyPlan: 'দৈনিক পরিকল্পনা পর্যালোচনা করুন',
      switchFocusRoadmap: 'ফোকাস রোডম্যাপ পরিবর্তন করুন',
    },
    preparing: {
      jobTitle: 'আজকের টপিকের পাঠ্য সহায়িকা প্রস্তুত হচ্ছে',
      tryAgain: 'আবার চেষ্টা করুন',
      browseNote:
        'এই পাঠ্য ইউনিটটি প্রস্তুত হওয়ার সময় আপনি নিশ্চিন্তে আপনার দৈনিক পরিকল্পনা বা রোডম্যাপ ঘুরে দেখতে পারেন।',
    },
    railAria: 'অনুশীলন কুইজ ও যাচাইকৃত শিক্ষণ রিসোর্সসমূহ',
    quizStatus: {
      generated: 'কুইজ শুরুর জন্য প্রস্তুত',
      started: 'কুইজ চলমান',
      submitted: 'কুইজ জমা দেওয়া হয়েছে',
      ai_reviewed: 'মূল্যায়ন সম্পন্ন',
      feedback_available: 'ফিডব্যাক উপলব্ধ',
      ready: 'প্রস্তুত',
    },
    quiz: {
      heading: 'দৈনিক অনুশীলন কুইজ',
      pausedDescription:
        'অনুশীলন কুইজ তৈরি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। তবে আপনার পাঠ্য সহায়িকা ও রিসোর্সসমূহ আগের মতোই পড়া যাবে।',
      activeDescription:
        'অনুশীলন কুইজ জমা দিলে আপনার দৈনিক পরিকল্পনার পরবর্তী ধারাবাহিক দিন আনলক হবে এবং প্রযোজ্য উত্তরগুলো স্তর-ভিত্তিক দক্ষতার প্রমাণে যুক্ত হবে।',
      continueCta: 'অনুশীলন কুইজ চালিয়ে যান',
      viewResultsCta: 'কুইজের ফলাফল দেখুন',
      preparingCta: 'কুইজ প্রস্তুত হচ্ছে...',
      startCta: 'অনুশীলন কুইজ শুরু করুন',
      jobTitle: 'আপনার টপিকের অনুশীলন কুইজ প্রস্তুত হচ্ছে',
    },
    explanation: {
      sectionAria: 'টপিকের বিস্তারিত ব্যাখ্যা',
      subtitle: 'ধারাবাহিক মূল ধারণা ও গুরুত্বপূর্ণ সারসংক্ষেপ',
      depthBadge: 'গভীরতা: {depth}',
      depths: {
        basic: 'মৌলিক',
        foundational: 'ভিত্তিমূলক',
        working: 'প্রায়োগিক',
        intermediate: 'মধ্যবর্তী',
        deep: 'গভীর',
        advanced: 'উন্নত',
        junior: 'জুনিয়র',
        mid: 'মিড',
        senior: 'সিনিয়র',
      },
      versionBadge: 'সংস্করণ {version}',
      emptyNotes: 'এই টপিকের পাঠ্য নোট প্রস্তুত করা হচ্ছে।',
      keyQuestionsHeading: 'নিজের বোঝাপড়া যাচাইয়ের মূল প্রশ্নসমূহ',
      keyQuestionsSubtitle:
        'নির্দেশিত ব্যাখ্যা দেখার আগে প্রতিটি প্রশ্নের উত্তর নিজে দেওয়ার চেষ্টা করুন।',
    },
    resources: {
      heading: 'যাচাইকৃত শিক্ষণ রিসোর্স',
      subtitle: 'বাহ্যিক নির্ভরযোগ্য উৎস লিংক',
      source: 'উৎস: {publisher}',
      verified: 'যাচাইকৃত {date}',
      opensInNewTab: '(নতুন ট্যাবে খুলবে)',
      types: {
        official_docs: 'অফিশিয়াল ডকস',
        release_notes: 'রিলিজ নোটস',
        article: 'আর্টিকেল',
        standard: 'মানদণ্ড',
        video: 'ভিডিও',
        other: 'রিসোর্স',
      },
    },
  },
  dailyPlan: {
    breadcrumbAria: 'ব্রেডক্রাম্ব নেভিগেশন',
    subtitle:
      'আপনার নির্ধারিত সময়ের সাথে সামঞ্জস্যপূর্ণ ধারাবাহিক শিক্ষণ দিন। কোনো দিন বাদ পড়লেও কোনো টপিক বাদ যায় না বা ইতিহাস বদলায় না।',
    rebuildPlan: 'পরিকল্পনা পুনর্গঠন করুন',
    todaysLearning: 'আজকের পড়াশোনা',
    roadmapTabsAria: 'লক করা রোডম্যাপের দৈনিক পরিকল্পনা নির্বাচন করুন',
    focusBadge: 'ফোকাস',
    dismissBannerAria: 'স্ট্যাটাস ব্যানার বন্ধ করুন',
    loadingAria: 'দৈনিক পরিকল্পনা লোড হচ্ছে',
    tryAgain: 'আবার চেষ্টা করুন',
    transientError: {
      title: 'সেবা সাময়িকভাবে পাওয়া যাচ্ছে না',
      body: 'এই মুহূর্তে আপনার দৈনিক পরিকল্পনা লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
    },
    disabledAlert: {
      title: 'পরিকল্পনা তৈরি ও পুনর্গঠন সাময়িকভাবে বন্ধ',
      body: 'দৈনিক পরিকল্পনা পরিবর্তন সাময়িকভাবে বন্ধ রয়েছে। আপনার বিদ্যমান ধারাবাহিক পরিকল্পনাটি কেবল পড়ার মোডে দেখা যাবে।',
    },
    banners: {
      focusUpdated:
        'ফোকাস রোডম্যাপ হালনাগাদ হয়েছে। এই পরিকল্পনাটি পড়তে এখন আপনি আজকের পড়াশোনা খুলতে পারেন।',
      planCreated:
        'দৈনিক {hours} ঘণ্টা হারে দৈনিক পরিকল্পনা তৈরি হয়েছে ({days}টি ধারাবাহিক দিন)।',
      planRebuilt:
        'দৈনিক {hours} ঘণ্টা হারে দৈনিক পরিকল্পনা পুনর্গঠন করা হয়েছে। সম্পন্ন দিন ও চলমান কুইজ অপরিবর্তিত রয়েছে।',
    },
    noFocusRoadmap: {
      title: 'এখনো কোনো ফোকাস রোডম্যাপ নির্বাচন করা হয়নি',
      body: 'ধারাবাহিক দৈনিক পরিকল্পনা তৈরি ও অনুসরণ করতে একটি ক্যারিয়ার রোডম্যাপ লক করে ফোকাস রোডম্যাপ হিসেবে নির্ধারণ করুন।',
      openRoadmaps: 'রোডম্যাপ খুলুন',
    },
    noDailyPlan: {
      title: 'এখনো কোনো দৈনিক পরিকল্পনা তৈরি হয়নি',
      body: 'এই লক করা রোডম্যাপটিকে ধারাবাহিক দিন ১..N সময়সূচিতে রূপান্তর করতে আপনার দৈনিক পড়াশোনার সময় নিশ্চিত করুন।',
      createCta: 'দৈনিক পরিকল্পনা তৈরি করুন',
      backToRoadmaps: 'রোডম্যাপে ফিরে যান',
    },
    metadataError: {
      title: 'লক করা রোডম্যাপের বিবরণ লোড করা যায়নি',
      bodyWithMessage:
        '{message} দৈনিক পরিকল্পনা তৈরি করতে রোডম্যাপ পুনরায় লোড করার চেষ্টা করুন।',
      retryCta: 'রোডম্যাপ পুনরায় লোড করুন',
    },
    refreshError: {
      title: 'সম্পূর্ণ তালিকা রিফ্রেশ করা যায়নি',
      bodyWithMessage:
        '{message} আপনার হালনাগাদকৃত দৈনিক পরিকল্পনা নিচে দেখানো হয়েছে।',
      retryCta: 'পুনরায় রিফ্রেশ করুন',
    },
    summary: {
      sectionAria: 'দৈনিক পরিকল্পনার সারসংক্ষেপ',
      dailyPace: 'দৈনিক গতি',
      hoursPerDay: '{hours} ঘণ্টা / দিন',
      roadmapVersion: 'রোডম্যাপ সংস্করণ {version}',
      roadmapVersionFocused: 'রোডম্যাপ সংস্করণ {version} · ফোকাস রোডম্যাপ',
      sequentialProgress: 'ধারাবাহিক অগ্রগতি',
      daysProgress: '{completed} / {total} দিন',
      progressAria: 'দৈনিক পরিকল্পনার সম্পন্নতা',
      currentDay: 'বর্তমান দিন',
      dayNumber: 'দিন {dayNo}',
      allDaysComplete: 'সকল দিন সম্পন্ন',
      drivesToday: 'আপনার আজকের পড়াশোনা পরিচালনা করে',
      nonFocusPlan: 'নন-ফোকাস রোডম্যাপ পরিকল্পনা',
    },
    timelineAria: 'ধারাবাহিক শিক্ষণ দিনসমূহ',
    actions: {
      studyDay: 'দিন {dayNo} পড়ুন',
      switchingFocus: 'ফোকাস পরিবর্তন হচ্ছে...',
      setAsFocusToStudy: 'পড়তে ফোকাস হিসেবে নির্ধারণ করুন',
      viewMastery: 'পারদর্শিতা দেখুন',
      loadingMoreDays: 'আরও দিন লোড হচ্ছে...',
      loadMoreDays: 'আরও দিন লোড করুন',
    },
    taskCard: {
      dayBadge: 'দিন {dayNo}',
      todayBadge: 'আজ',
      currentDayBadge: 'বর্তমান দিন',
      effortHours: '{hours} ঘণ্টা',
      locked: 'লক করা',
      unlockHint: 'আনলক করতে দিন {dayNo} সম্পন্ন করুন',
      status: {
        completed: 'সম্পন্ন',
        in_progress: 'চলমান',
        pending: 'আসন্ন',
      },
      levels: {
        junior: 'জুনিয়র',
        mid: 'মিড-লেভেল',
        senior: 'সিনিয়র',
      },
    },
    hoursModal: {
      createTitle: 'দৈনিক পড়াশোনার সময় নিশ্চিত করুন',
      rebuildTitle: 'দৈনিক পরিকল্পনা পুনর্গঠন করুন',
      createDescription:
        'প্রতিদিন কত ঘণ্টা পড়াশোনা করতে পারবেন তা নির্বাচন করুন। নিশ্চিতকৃত সময় আপনার প্রোফাইলেও সংরক্ষিত হবে।',
      createDescriptionWithTitle:
        '{roadmapTitle}-এর জন্য প্রতিদিন কত ঘণ্টা পড়াশোনা করতে পারবেন তা নির্বাচন করুন। নিশ্চিতকৃত সময় আপনার প্রোফাইলেও সংরক্ষিত হবে।',
      rebuildDescription:
        'আপনার দৈনিক পড়াশোনার গতি হালনাগাদ করুন। শুধুমাত্র ভবিষ্যতের বাকি দিনগুলো পুনর্বিন্যাস করা হবে।',
      rebuildDescriptionWithTitle:
        '{roadmapTitle}-এর জন্য আপনার দৈনিক পড়াশোনার গতি হালনাগাদ করুন। শুধুমাত্র ভবিষ্যতের বাকি দিনগুলো পুনর্বিন্যাস করা হবে।',
      rebuildNotice:
        'পুনর্গঠন কখনোই আপনার লক করা রোডম্যাপ, সম্পন্ন হওয়া দিন অথবা চলমান কুইজযুক্ত কোনো দিন পরিবর্তন করে না।',
      quickSelect: 'দ্রুত নির্বাচন',
      presetsAria: 'দৈনিক পড়াশোনার সময়ের পূর্বনির্ধারিত বিকল্পসমূহ',
      presetHours: '{hours} ঘণ্টা',
      hoursInputLabel: 'দৈনিক ঘণ্টা (০.৫ – ১২, ধাপ ০.৫)',
      decreaseAria: 'দৈনিক সময় ০.৫ ঘণ্টা কমান',
      increaseAria: 'দৈনিক সময় ০.৫ ঘণ্টা বাড়ান',
      hoursPlaceholder: 'যেমন ২',
      weeklyHint:
        'ধারাবাহিক শিক্ষণ দিনজুড়ে আনুমানিক {hours} ঘণ্টা / সপ্তাহ (কোনো দিন বাদ পড়লেও পাঠ বাদ যায় না)।',
      emptyHint:
        'একটি পূর্বনির্ধারিত সময় বেছে নিন অথবা প্রতিদিন আপনার সুবিধাজনক ঘণ্টা লিখুন (০.৫ ব্যবধানে ০.৫ থেকে ১২)।',
      validationRange:
        '০.৫ ঘণ্টা ব্যবধানে ০.৫ থেকে ১২ ঘণ্টার মধ্যে দৈনিক পড়াশোনার সময় লিখুন।',
      validationMissingPlanId: 'পুনর্গঠনের জন্য দৈনিক পরিকল্পনার আইডি পাওয়া যায়নি।',
      creatingPlan: 'পরিকল্পনা তৈরি হচ্ছে...',
      rebuildingPlan: 'পরিকল্পনা পুনর্গঠন হচ্ছে...',
      retryInSeconds: '{seconds} সেকেন্ড পর আবার চেষ্টা করুন',
      createSubmit: 'দৈনিক পরিকল্পনা তৈরি করুন',
      rebuildSubmit: 'সংরক্ষণ ও পুনর্গঠন করুন',
    },
  },
} as const satisfies Widen<typeof enDashboardLearning>;
