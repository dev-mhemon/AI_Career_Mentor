/**
 * Phase 4 Cluster A bilingual message catalogs:
 * - `profile` (Standalone Profile page `/profile`)
 * - `careerGoals` (Career Profile page `/career-profile`, goals, skills, preferences)
 * - `settings` (Account & Settings page `/settings`, learning settings + UI language selector,
 *   contact channels, verified contact prompt, identity linking, account deletion)
 *
 * Quality Rules:
 * - Natural, idiomatic standard Bengali script (প্রমিত বাংলা) — zero Banglish.
 * - Every leaf string in `bnProfileSettings` contains Bengali Unicode (`/[\u0980-\u09ff]/`).
 * - Preserves `R11`/`R35` non-guarantee boundaries (never uses "Job Ready" / "চাকরির জন্য প্রস্তুত").
 */

export const enProfileSettings = {
  profile: {
    heading: 'Profile',
    description:
      'Manage your personal information, background, and experience level.',
  },
  careerGoals: {
    heading: 'Career Profile',
    description: 'Your goals, skills and learning preferences in one place.',
    addGoalButton: 'Add a career goal',
    goalLimitTooltip:
      'You have {active} active goals (maximum {max}). Discontinue one to add another.',
    goalsHeading: 'Career goals',
    activeCountBadge: '{active} / {max} active',
    statusHeadings: {
      confirmed: 'Confirmed goals',
      awaiting_confirmation: 'Awaiting confirmation',
      clarifying: 'Needs clarification',
      discontinued: 'Discontinued goals',
    },
    inlineSteps: {
      step1Label: '1. Career Goal',
      step1Title: 'Career Goal',
      step2Label: '2. Confirm Role',
      step2Title: 'Confirm Role',
      stepCounter: 'Step {current} of {total}',
      stepsAria: 'Add career goal steps',
      progressAria: 'Add career goal progress: Step {current} of {total}',
      progressValueText: 'Step {current} of {total}: {title}',
    },
    addGoalRegionAria: 'Add a career goal',
    reviewConfirmRegionAria: 'Review and confirm career goal',
    cancel: 'Cancel',
    emptyTitle: 'You have no career goals yet. Add one to get started.',
    emptyDescription:
      'Add a technology career goal and confirm your target level to build a structured roadmap.',
    showMoreGoals: 'Show more goals',
    sidebarAria: 'Skills and learning preferences',
    toasts: {
      goalConfirmed: 'Career goal confirmed.',
      goalUpdated: 'Goal updated.',
      goalDiscontinuedWithRoadmap:
        'Goal discontinued. Its roadmap was archived and your progress and evidence were kept.',
      goalDiscontinued:
        'Goal discontinued. Your progress and evidence were kept.',
      skillsUpdated: 'Skills updated.',
      preferencesUpdated: 'Learning preferences updated.',
    },
    discontinueModal: {
      title: 'Discontinue this goal?',
      description:
        'Its linked roadmap will be archived and Focus will move to another active roadmap if needed. Your progress and learning evidence are kept.',
      descriptionRoadmapHint:
        'If you only want to change Career Level or adjust topics on this same goal, use Change Career Level or Request Change (Merge) on the roadmap instead of discontinuing.',
      careerGoalLabel: 'Career goal',
      roadmapLabel: 'Roadmap:',
      cancel: 'Cancel',
      confirm: 'Discontinue goal',
    },
    item: {
      careerGoalOverline: 'Career goal',
      suggestedRoadmap: 'Suggested roadmap',
      roadmap: 'Roadmap',
      levelLabel: 'Level',
      levels: {
        junior: 'Junior',
        mid: 'Mid',
        senior: 'Senior',
      },
      archivedOn: 'Archived {date}',
      preservedEvidence: 'Progress & shared skill evidence preserved',
      actionNeededClarifying:
        'Action needed — answer one quick question to match your roadmap.',
      actionNeededConfirm:
        'Action needed — confirm your roadmap and level to lock this goal.',
      editGoalLabel: 'Edit goal',
      characterCount: '{count} / {max} characters',
      cancel: 'Cancel',
      saving: 'Saving...',
      saveGoal: 'Save goal',
      confirmedImmutableNotice: 'Confirmed goal text cannot be edited.',
      discontinue: 'Discontinue',
      discontinueGoalAria: 'Discontinue goal: {goal}',
      viewRoadmap: 'View Roadmap',
      resumeClarification: 'Resume clarification',
      reviewAndConfirm: 'Review & confirm',
      editGoalText: 'Edit goal text',
    },
    preferences: {
      heading: 'Learning preferences',
      learningStyleLabel: 'Learning style',
      dailyStudyHoursLabel: 'Daily study hours',
      timezoneLabel: 'Timezone',
      notSet: 'Not set',
      hoursValue: '{hours} h',
      styles: {
        reading: 'Reading',
        hands_on: 'Hands-on',
        visual: 'Visual',
        mixed: 'Mixed',
      },
      editPreferences: 'Edit preferences',
      editProfile: 'Edit profile',
      modalTitle: 'Edit learning preferences',
      modalDescription: 'Pick the learning style that fits you best.',
    },
    skills: {
      heading: 'Skills',
      headingWithCount: 'Skills ({count})',
      editSkills: 'Edit skills',
      listAria: 'Your skills',
      badges: {
        selfReported: 'Self-reported',
        selfReportedTitle:
          'Self-reported skill — starts at Learning until verified by practice',
        not_started: 'Not started',
        learning: 'Learning',
        practicing: 'Practicing',
        proficient: 'Proficient',
        needsClarification: 'Needs clarification',
      },
      emptyNoneTitle: 'No prior technical skills (you are starting from zero).',
      emptyNoneDescription:
        'Your profile is set to complete beginner. You can add skills anytime as you learn.',
      emptyDefaultTitle: 'No skills added yet.',
      emptyDefaultDescription:
        'Add your existing technical skills so your career roadmaps match your background.',
      modalTitle: 'Edit skills',
      modalDescription:
        'Self-reported skills start at Learning unless stronger practice evidence exists. Updating skills never silently alters a locked roadmap.',
    },
  },
  settings: {
    transientError: {
      title: 'Service Temporarily Unavailable',
      body: 'We could not load your account and settings right now. Please try again in a moment.',
      tryAgain: 'Try Again',
      signOut: 'Sign Out',
    },
    heading: 'Account & Settings',
    description:
      'Manage your account overview, contact verification, learning preferences, and security settings.',
    suspendedAlert: {
      title: 'Your account is suspended',
      body: 'Learning features are currently disabled, but you can review your account details, sign out, or permanently delete your account.',
    },
    contactVerifiedAlert: 'Your contact method has been verified successfully.',
    overview: {
      heading: 'Account Overview',
      fullNameLabel: 'Full Name',
      profileCompletenessLabel: 'Profile Completeness',
      complete: 'Complete',
      incomplete: 'Incomplete',
      emailLabel: 'Email',
      phoneLabel: 'Phone',
      notSet: 'Not set',
      verified: 'Verified',
      currentRoleLabel: 'Current Role',
      experienceLevelLabel: 'Experience Level',
      experienceLevels: {
        beginner: 'Beginner',
        junior: 'Junior',
        mid: 'Mid-Level',
        senior: 'Senior',
      },
      educationLabel: 'Education',
      accountStatusLabel: 'Account Status',
      statusActive: 'Active',
      statusSuspended: 'Suspended',
      deletionEligibilityLabel: 'Deletion Eligibility',
      eligible: 'Eligible',
      unavailable: 'Unavailable',
      featureAccessLabel: 'Feature Access',
      featureStatusAria: '{label}: {status}',
      featureEnabled: 'Enabled',
      featureDisabled: 'Disabled',
      features: {
        roadmap_generator: 'Roadmap Generation',
        roadmap_generation: 'Roadmap Generation',
        daily_plan: 'Daily Plan',
        quiz_practice: 'Quiz Practice',
        ai_practice_review: 'AI Practice Review',
        progress_tracking: 'Progress Tracking',
        ai_mentor: 'AI Mentor',
        technology_update: 'Technology Updates',
      },
      editProfile: 'Edit Profile',
    },
    learning: {
      heading: 'Learning Settings',
      description: 'Configure your daily study schedule and local timezone.',
      suspendedNotice:
        'Learning settings cannot be modified while your account is suspended.',
      timezoneLabel: 'Timezone',
      autoDetect: 'Auto-detect',
      preferredDailyHoursLabel: 'Preferred Daily Hours',
      retry: 'Retry',
      save: 'Save',
      saving: 'Saving...',
      savedToast: 'Learning settings saved.',
      language: {
        heading: 'Interface Language',
        description:
          'Choose your preferred display language across navigation, forms, and settings. Changes apply immediately.',
        groupAria: 'Interface language selection',
        bnLabel: 'Bangla',
        enLabel: 'English',
        switchToBangla: 'Switch interface language to Bangla',
        switchToEnglish: 'Switch interface language to English',
      },
      appearance: {
        heading: 'Appearance',
        description:
          'Switch between Light and Dark mode across the workspace. Changes apply immediately.',
        groupAria: 'Theme appearance selection',
        lightLabel: 'Light',
        darkLabel: 'Dark',
        switchToLight: 'Switch appearance to Light mode',
        switchToDark: 'Switch appearance to Dark mode',
      },
    },
    contact: {
      heading: 'Contact Channels',
      description:
        'Add and verify an email address or Bangladesh mobile number to secure your account.',
      suspendedNotice:
        'Adding or verifying contact methods is unavailable while your account is suspended.',
      primaryFallback: 'Primary contact method',
      verifiedBadge: 'Verified',
      emailTab: 'Email',
      phoneTab: 'Phone',
      emailLabel: 'Email Address',
      phoneLabel: 'Bangladesh Mobile Number',
      emailPlaceholder: 'Enter your email',
      phoneHint: 'Bangladesh mobile numbers only (e.g. 01XXXXXXXXX).',
      sendCode: 'Send Verification Code',
      sendingCode: 'Sending code...',
    },
    verifiedPrompt: {
      title: 'Verified Contact Required',
      body: 'Your account does not have a verified email or phone number yet. Add and verify a contact channel below before performing security-sensitive actions such as account deletion.',
      addContact: 'Add Contact',
    },
    identityLinking: {
      heading: 'Linked Identities',
      description:
        'Connect Google or Facebook to your account for faster sign-in.',
      verifiedContactNote:
        'Your account must have a verified contact method (email or phone) to link a social account.',
      googleName: 'Google',
      googleDescription: 'Sign in with Google',
      facebookName: 'Facebook',
      facebookDescription: 'Sign in with Facebook',
      connected: 'Connected',
      connect: 'Connect',
      connecting: 'Connecting...',
      connectAccountAria: 'Connect {provider} account',
      suspendedError:
        'Cannot link social accounts while your account is suspended.',
      verifiedRequiredError:
        'A verified email or phone number is required before linking a social account.',
      accountLinkedToast: '{provider} account linked.',
      linkFailedError: 'Failed to link social account. Please try again.',
    },
    accountDeletion: {
      dangerZoneBadge: 'Danger Zone',
      heading: 'Account Deletion',
      description:
        'Permanently delete your account, profile, learning roadmaps, and practice history. Raw text and messages are retained for up to 90 days for safety compliance, and AI operational logs are automatically purged within 30 days. This action cannot be undone.',
      suspendedNotice:
        'Account deletion remains available while your account is suspended.',
      deleteButton: 'Delete Account',
      modalTitle: 'Are you sure?',
      modalDescriptionPassword:
        'This action cannot be undone. Enter your account password below to confirm deletion.',
      modalDescriptionSession:
        'This action cannot be undone. Confirm below to permanently delete your account.',
      pollingStatus: 'Processing account deletion, please wait...',
      passwordLabel: 'Account Password',
      passwordPlaceholder: 'Password',
      sessionVerificationNote:
        'Your identity will be verified through your active sign-in session.',
      sessionVerificationNoteWithProviders:
        'Your identity will be verified through your active sign-in session ({providers}).',
      cancel: 'Cancel',
      confirmDeletion: 'Confirm Deletion',
      deleting: 'Deleting...',
      genericError: 'Something went wrong. Please try again.',
      incorrectPasswordError: 'Incorrect password.',
      pollStatusError: 'Unable to verify account deletion status.',
    },
  },
} as const;

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };

export const bnProfileSettings = {
  profile: {
    heading: 'প্রোফাইল',
    description:
      'আপনার ব্যক্তিগত তথ্য, পটভূমি ও অভিজ্ঞতার স্তর পরিচালনা করুন।',
  },
  careerGoals: {
    heading: 'ক্যারিয়ার প্রোফাইল',
    description:
      'আপনার ক্যারিয়ার লক্ষ্য, দক্ষতা ও শেখার পছন্দসমূহ এক জায়গায়।',
    addGoalButton: 'নতুন ক্যারিয়ার লক্ষ্য যোগ করুন',
    goalLimitTooltip:
      'আপনার {active}টি সক্রিয় লক্ষ্য রয়েছে (সর্বোচ্চ {max}টি)। নতুন লক্ষ্য যোগ করতে বিদ্যমান একটি বন্ধ করুন।',
    goalsHeading: 'ক্যারিয়ার লক্ষ্যসমূহ',
    activeCountBadge: '{active} / {max} সক্রিয়',
    statusHeadings: {
      confirmed: 'নিশ্চিতকৃত লক্ষ্যসমূহ',
      awaiting_confirmation: 'নিশ্চিতকরণের অপেক্ষায়',
      clarifying: 'স্পষ্টকরণ প্রয়োজন',
      discontinued: 'বন্ধকৃত লক্ষ্যসমূহ',
    },
    inlineSteps: {
      step1Label: '১. ক্যারিয়ার লক্ষ্য',
      step1Title: 'ক্যারিয়ার লক্ষ্য',
      step2Label: '২. পেশা নিশ্চিতকরণ',
      step2Title: 'পেশা নিশ্চিতকরণ',
      stepCounter: '{total}টির মধ্যে ধাপ {current}',
      stepsAria: 'নতুন ক্যারিয়ার লক্ষ্য যোগ করার ধাপসমূহ',
      progressAria:
        'নতুন ক্যারিয়ার লক্ষ্য যোগ করার অগ্রগতি: {total}টির মধ্যে ধাপ {current}',
      progressValueText: '{total}টির মধ্যে ধাপ {current}: {title}',
    },
    addGoalRegionAria: 'নতুন ক্যারিয়ার লক্ষ্য যোগ করুন',
    reviewConfirmRegionAria: 'ক্যারিয়ার লক্ষ্য পর্যালোচনা ও নিশ্চিত করুন',
    cancel: 'বাতিল করুন',
    emptyTitle: 'আপনার এখনো কোনো ক্যারিয়ার লক্ষ্য নেই। শুরু করতে একটি যোগ করুন।',
    emptyDescription:
      'সুশৃঙ্খল রোডম্যাপ তৈরি করতে একটি প্রযুক্তিভিত্তিক ক্যারিয়ার লক্ষ্য যোগ করুন এবং আপনার কাঙ্ক্ষিত স্তর নিশ্চিত করুন।',
    showMoreGoals: 'আরও লক্ষ্য দেখুন',
    sidebarAria: 'দক্ষতা ও শেখার পছন্দসমূহ',
    toasts: {
      goalConfirmed: 'ক্যারিয়ার লক্ষ্য নিশ্চিত হয়েছে।',
      goalUpdated: 'ক্যারিয়ার লক্ষ্য হালনাগাদ হয়েছে।',
      goalDiscontinuedWithRoadmap:
        'লক্ষ্যটি বন্ধ করা হয়েছে। এর রোডম্যাপ আর্কাইভ করা হয়েছে এবং আপনার অগ্রগতি ও অর্জিত প্রমাণ সংরক্ষিত রয়েছে।',
      goalDiscontinued:
        'লক্ষ্যটি বন্ধ করা হয়েছে। আপনার অগ্রগতি ও অর্জিত প্রমাণ সংরক্ষিত রয়েছে।',
      skillsUpdated: 'দক্ষতাসমূহ হালনাগাদ হয়েছে।',
      preferencesUpdated: 'শেখার পছন্দসমূহ হালনাগাদ হয়েছে।',
    },
    discontinueModal: {
      title: 'এই লক্ষ্যটি কি বন্ধ করতে চান?',
      description:
        'এর সাথে যুক্ত রোডম্যাপটি আর্কাইভ করা হবে এবং প্রয়োজনে অন্য একটি সক্রিয় রোডম্যাপে ফোকাস স্থানান্তর করা হবে। আপনার অগ্রগতি ও শেখার প্রমাণ সংরক্ষিত থাকবে।',
      descriptionRoadmapHint:
        'আপনি যদি কেবল এই লক্ষ্যের ক্যারিয়ার স্তর পরিবর্তন বা টপিক সমন্বয় করতে চান, তবে লক্ষ্যটি বন্ধ না করে রোডম্যাপ থেকে ক্যারিয়ার স্তর পরিবর্তন অথবা পরিবর্তন অনুরোধ (মার্জ) ব্যবহার করুন।',
      careerGoalLabel: 'ক্যারিয়ার লক্ষ্য',
      roadmapLabel: 'রোডম্যাপ:',
      cancel: 'বাতিল করুন',
      confirm: 'লক্ষ্য বন্ধ করুন',
    },
    item: {
      careerGoalOverline: 'ক্যারিয়ার লক্ষ্য',
      suggestedRoadmap: 'প্রস্তাবিত রোডম্যাপ',
      roadmap: 'রোডম্যাপ',
      levelLabel: 'স্তর',
      levels: {
        junior: 'জুনিয়র',
        mid: 'মিড',
        senior: 'সিনিয়র',
      },
      archivedOn: 'আর্কাইভ করা হয়েছে: {date}',
      preservedEvidence: 'অগ্রগতি ও যৌথ দক্ষতার প্রমাণ সংরক্ষিত রয়েছে',
      actionNeededClarifying:
        'পদক্ষেপ প্রয়োজন — আপনার রোডম্যাপ নির্ধারণের জন্য একটি সংক্ষিপ্ত প্রশ্নের উত্তর দিন।',
      actionNeededConfirm:
        'পদক্ষেপ প্রয়োজন — লক্ষ্যটি চূড়ান্ত করতে আপনার রোডম্যাপ ও স্তর নিশ্চিত করুন।',
      editGoalLabel: 'লক্ষ্য সম্পাদনা করুন',
      characterCount: '{count} / {max} অক্ষর',
      cancel: 'বাতিল করুন',
      saving: 'সংরক্ষিত হচ্ছে...',
      saveGoal: 'লক্ষ্য সংরক্ষণ করুন',
      confirmedImmutableNotice:
        'নিশ্চিতকৃত ক্যারিয়ার লক্ষ্যের লেখা পরিবর্তন করা যাবে না।',
      discontinue: 'বন্ধ করুন',
      discontinueGoalAria: 'লক্ষ্য বন্ধ করুন: {goal}',
      viewRoadmap: 'রোডম্যাপ দেখুন',
      resumeClarification: 'স্পষ্টকরণ চালিয়ে যান',
      reviewAndConfirm: 'পর্যালোচনা ও নিশ্চিত করুন',
      editGoalText: 'লক্ষ্যের লেখা সম্পাদনা করুন',
    },
    preferences: {
      heading: 'শেখার পছন্দসমূহ',
      learningStyleLabel: 'শেখার ধরন',
      dailyStudyHoursLabel: 'দৈনিক পড়াশোনার সময়',
      timezoneLabel: 'টাইমজোন',
      notSet: 'নির্ধারিত নয়',
      hoursValue: '{hours} ঘণ্টা',
      styles: {
        reading: 'পড়ে শেখা',
        hands_on: 'হাতে-কলমে',
        visual: 'দৃশ্যমান',
        mixed: 'মিশ্র',
      },
      editPreferences: 'পছন্দসমূহ সম্পাদনা করুন',
      editProfile: 'প্রোফাইল সম্পাদনা করুন',
      modalTitle: 'শেখার পছন্দসমূহ সম্পাদনা করুন',
      modalDescription: 'আপনার জন্য সবচেয়ে উপযোগী শেখার ধরনটি বেছে নিন।',
    },
    skills: {
      heading: 'দক্ষতাসমূহ',
      headingWithCount: 'দক্ষতাসমূহ ({count})',
      editSkills: 'দক্ষতা সম্পাদনা করুন',
      listAria: 'আপনার দক্ষতাসমূহ',
      badges: {
        selfReported: 'স্ব-প্রদত্ত',
        selfReportedTitle:
          'স্ব-প্রদত্ত দক্ষতা — অনুশীলনের মাধ্যমে যাচাই না হওয়া পর্যন্ত এটি শিখছেন ধাপে থাকে',
        not_started: 'শুরু হয়নি',
        learning: 'শিখছেন',
        practicing: 'অনুশীলনরত',
        proficient: 'দক্ষ',
        needsClarification: 'স্পষ্টকরণ প্রয়োজন',
      },
      emptyNoneTitle: 'পূর্ববর্তী কোনো প্রযুক্তিগত দক্ষতা নেই (শূন্য থেকে শুরু)।',
      emptyNoneDescription:
        'আপনার প্রোফাইল সম্পূর্ণ নতুন শিক্ষার্থী হিসেবে নির্ধারিত রয়েছে। শেখার অগ্রগতির সাথে সাথে যেকোনো সময় দক্ষতা যোগ করতে পারবেন।',
      emptyDefaultTitle: 'এখনো কোনো দক্ষতা যোগ করা হয়নি।',
      emptyDefaultDescription:
        'আপনার বর্তমান প্রযুক্তিগত দক্ষতাগুলো যোগ করুন যাতে ক্যারিয়ার রোডম্যাপ আপনার পটভূমির সাথে মানানসই হয়।',
      modalTitle: 'দক্ষতা সম্পাদনা করুন',
      modalDescription:
        'অনুশীলনের শক্তিশালী প্রমাণ না থাকা পর্যন্ত স্ব-প্রদত্ত দক্ষতাগুলো শিখছেন ধাপ থেকে শুরু হয়। দক্ষতা হালনাগাদ করলে লক করা রোডম্যাপ কখনোই নীরবে পরিবর্তিত হয় না।',
    },
  },
  settings: {
    transientError: {
      title: 'সেবা সাময়িকভাবে পাওয়া যাচ্ছে না',
      body: 'এই মুহূর্তে আপনার অ্যাকাউন্ট ও সেটিংস লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
      signOut: 'সাইন আউট',
    },
    heading: 'অ্যাকাউন্ট ও সেটিংস',
    description:
      'আপনার অ্যাকাউন্ট সারসংক্ষেপ, যোগাযোগ যাচাইকরণ, শেখার পছন্দসমূহ ও নিরাপত্তা সেটিংস পরিচালনা করুন।',
    suspendedAlert: {
      title: 'আপনার অ্যাকাউন্টটি স্থগিত করা হয়েছে',
      body: 'শেখার ফিচারগুলো বর্তমানে বন্ধ রয়েছে, তবে আপনি আপনার অ্যাকাউন্টের তথ্য দেখতে, সাইন আউট করতে অথবা স্থায়ীভাবে অ্যাকাউন্ট মুছে ফেলতে পারবেন।',
    },
    contactVerifiedAlert:
      'আপনার যোগাযোগের মাধ্যমটি সফলভাবে যাচাই করা হয়েছে।',
    overview: {
      heading: 'অ্যাকাউন্ট সারসংক্ষেপ',
      fullNameLabel: 'পূর্ণ নাম',
      profileCompletenessLabel: 'প্রোফাইল সম্পূর্ণতা',
      complete: 'সম্পূর্ণ',
      incomplete: 'অসম্পূর্ণ',
      emailLabel: 'ইমেইল',
      phoneLabel: 'ফোন নম্বর',
      notSet: 'নির্ধারিত নয়',
      verified: 'যাচাইকৃত',
      currentRoleLabel: 'বর্তমান পেশা',
      experienceLevelLabel: 'অভিজ্ঞতার স্তর',
      experienceLevels: {
        beginner: 'নতুন শিক্ষার্থী',
        junior: 'জুনিয়র',
        mid: 'মিড-লেভেল',
        senior: 'সিনিয়র',
      },
      educationLabel: 'শিক্ষাগত যোগ্যতা',
      accountStatusLabel: 'অ্যাকাউন্টের অবস্থা',
      statusActive: 'সক্রিয়',
      statusSuspended: 'স্থগিত',
      deletionEligibilityLabel: 'অ্যাকাউন্ট মুছে ফেলার যোগ্যতা',
      eligible: 'যোগ্য',
      unavailable: 'অনুপলব্ধ',
      featureAccessLabel: 'ফিচার ব্যবহারের অনুমতি',
      featureStatusAria: '{label} — অবস্থা: {status}',
      featureEnabled: 'চালু',
      featureDisabled: 'বন্ধ',
      features: {
        roadmap_generator: 'রোডম্যাপ তৈরি',
        roadmap_generation: 'রোডম্যাপ তৈরি',
        daily_plan: 'দৈনিক পরিকল্পনা',
        quiz_practice: 'কুইজ অনুশীলন',
        ai_practice_review: 'এআই অনুশীলন মূল্যায়ন',
        progress_tracking: 'অগ্রগতি পর্যবেক্ষণ',
        ai_mentor: 'এআই মেন্টর',
        technology_update: 'প্রযুক্তি আপডেট',
      },
      editProfile: 'প্রোফাইল সম্পাদনা করুন',
    },
    learning: {
      heading: 'শেখার সেটিংস',
      description:
        'আপনার দৈনিক পড়াশোনার সময়সূচি ও স্থানীয় টাইমজোন নির্ধারণ করুন।',
      suspendedNotice:
        'অ্যাকাউন্ট স্থগিত থাকা অবস্থায় শেখার সেটিংস পরিবর্তন করা যাবে না।',
      timezoneLabel: 'টাইমজোন',
      autoDetect: 'স্বয়ংক্রিয় শনাক্তকরণ',
      preferredDailyHoursLabel: 'দৈনিক পড়াশোনার পছন্দের সময় (ঘণ্টা)',
      retry: 'আবার চেষ্টা করুন',
      save: 'সংরক্ষণ করুন',
      saving: 'সংরক্ষিত হচ্ছে...',
      savedToast: 'শেখার সেটিংস সংরক্ষিত হয়েছে।',
      language: {
        heading: 'ইন্টারফেসের ভাষা',
        description:
          'নেভিগেশন, ফর্ম ও সেটিংস দেখার জন্য আপনার পছন্দের ভাষা নির্বাচন করুন। পরিবর্তন সাথে সাথে কার্যকর হবে।',
        groupAria: 'ইন্টারফেসের ভাষা নির্বাচন',
        bnLabel: 'বাংলা',
        enLabel: 'ইংরেজি',
        switchToBangla: 'ইন্টারফেসের ভাষা বাংলায় পরিবর্তন করুন',
        switchToEnglish: 'ইন্টারফেসের ভাষা ইংরেজিতে পরিবর্তন করুন',
      },
      appearance: {
        heading: 'থিম ও দৃশ্যমানতা',
        description:
          'পুরো ওয়ার্কস্পেসের জন্য লাইট অথবা ডার্ক মোড নির্বাচন করুন। পরিবর্তন সাথে সাথে কার্যকর হবে।',
        groupAria: 'থিম নির্বাচন',
        lightLabel: 'লাইট',
        darkLabel: 'ডার্ক',
        switchToLight: 'থিম লাইট মোডে পরিবর্তন করুন',
        switchToDark: 'থিম ডার্ক মোডে পরিবর্তন করুন',
      },
    },
    contact: {
      heading: 'যোগাযোগের মাধ্যম',
      description:
        'আপনার অ্যাকাউন্ট সুরক্ষিত রাখতে একটি ইমেইল ঠিকানা অথবা বাংলাদেশি মোবাইল নম্বর যোগ করে যাচাই করুন।',
      suspendedNotice:
        'অ্যাকাউন্ট স্থগিত থাকা অবস্থায় যোগাযোগের মাধ্যম যোগ বা যাচাই করা যাবে না।',
      primaryFallback: 'প্রাথমিক যোগাযোগের মাধ্যম',
      verifiedBadge: 'যাচাইকৃত',
      emailTab: 'ইমেইল',
      phoneTab: 'ফোন',
      emailLabel: 'ইমেইল ঠিকানা',
      phoneLabel: 'বাংলাদেশি মোবাইল নম্বর',
      emailPlaceholder: 'আপনার ইমেইল লিখুন',
      phoneHint: 'শুধুমাত্র বাংলাদেশি মোবাইল নম্বর (যেমন 01XXXXXXXXX)।',
      sendCode: 'যাচাইকরণ কোড পাঠান',
      sendingCode: 'কোড পাঠানো হচ্ছে...',
    },
    verifiedPrompt: {
      title: 'যাচাইকৃত যোগাযোগের মাধ্যম প্রয়োজন',
      body: 'আপনার অ্যাকাউন্টে এখনো কোনো যাচাইকৃত ইমেইল বা ফোন নম্বর যুক্ত নেই। অ্যাকাউন্ট মুছে ফেলার মতো নিরাপত্তাসংক্রান্ত কাজ করার আগে নিচে একটি যোগাযোগের মাধ্যম যোগ করে যাচাই করুন।',
      addContact: 'যোগাযোগ যোগ করুন',
    },
    identityLinking: {
      heading: 'যুক্ত অ্যাকাউন্টসমূহ',
      description:
        'দ্রুত লগইনের জন্য আপনার অ্যাকাউন্টের সাথে গুগল অথবা ফেসবুক যুক্ত করুন।',
      verifiedContactNote:
        'সামাজিক অ্যাকাউন্ট যুক্ত করতে আপনার অ্যাকাউন্টে একটি যাচাইকৃত যোগাযোগের মাধ্যম (ইমেইল বা ফোন) থাকতে হবে।',
      googleName: 'গুগল',
      googleDescription: 'গুগল দিয়ে লগইন করুন',
      facebookName: 'ফেসবুক',
      facebookDescription: 'ফেসবুক দিয়ে লগইন করুন',
      connected: 'যুক্ত রয়েছে',
      connect: 'যুক্ত করুন',
      connecting: 'যুক্ত হচ্ছে...',
      connectAccountAria: '{provider} অ্যাকাউন্ট যুক্ত করুন',
      suspendedError:
        'অ্যাকাউন্ট স্থগিত থাকা অবস্থায় সামাজিক অ্যাকাউন্ট যুক্ত করা যাবে না।',
      verifiedRequiredError:
        'সামাজিক অ্যাকাউন্ট যুক্ত করার আগে একটি যাচাইকৃত ইমেইল বা ফোন নম্বর প্রয়োজন।',
      accountLinkedToast: '{provider} অ্যাকাউন্ট যুক্ত হয়েছে।',
      linkFailedError:
        'সামাজিক অ্যাকাউন্ট যুক্ত করা ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
    },
    accountDeletion: {
      dangerZoneBadge: 'সতর্কতা অঞ্চল',
      heading: 'অ্যাকাউন্ট মুছে ফেলুন',
      description:
        'আপনার অ্যাকাউন্ট, প্রোফাইল, শিক্ষণ রোডম্যাপ ও অনুশীলনের ইতিহাস স্থায়ীভাবে মুছে ফেলুন। নিরাপত্তা নীতির আওতায় মূল লেখা ও বার্তা সর্বোচ্চ ৯০ দিন সংরক্ষিত থাকে এবং এআই পরিচালনা লগ ৩০ দিনের মধ্যে স্বয়ংক্রিয়ভাবে মুছে ফেলা হয়। এই কাজটি আর পূর্বাবস্থায় ফেরানো যাবে না।',
      suspendedNotice:
        'অ্যাকাউন্ট স্থগিত থাকা অবস্থাতেও অ্যাকাউন্ট মুছে ফেলার সুবিধা চালু রয়েছে।',
      deleteButton: 'অ্যাকাউন্ট মুছে ফেলুন',
      modalTitle: 'আপনি কি নিশ্চিত?',
      modalDescriptionPassword:
        'এই কাজটি আর পূর্বাবস্থায় ফেরানো যাবে না। অ্যাকাউন্ট মুছে ফেলা নিশ্চিত করতে নিচে আপনার অ্যাকাউন্টের পাসওয়ার্ড লিখুন।',
      modalDescriptionSession:
        'এই কাজটি আর পূর্বাবস্থায় ফেরানো যাবে না। আপনার অ্যাকাউন্ট স্থায়ীভাবে মুছে ফেলতে নিচে নিশ্চিত করুন।',
      pollingStatus:
        'অ্যাকাউন্ট মুছে ফেলার প্রক্রিয়া চলমান আছে, অনুগ্রহ করে অপেক্ষা করুন...',
      passwordLabel: 'অ্যাকাউন্টের পাসওয়ার্ড',
      passwordPlaceholder: 'পাসওয়ার্ড',
      sessionVerificationNote:
        'আপনার সক্রিয় লগইন সেশনের মাধ্যমে আপনার পরিচয় যাচাই করা হবে।',
      sessionVerificationNoteWithProviders:
        'আপনার সক্রিয় লগইন সেশনের ({providers}) মাধ্যমে আপনার পরিচয় যাচাই করা হবে।',
      cancel: 'বাতিল করুন',
      confirmDeletion: 'মুছে ফেলা নিশ্চিত করুন',
      deleting: 'মুছে ফেলা হচ্ছে...',
      genericError: 'কিছু একটা সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      incorrectPasswordError: 'পাসওয়ার্ড সঠিক নয়।',
      pollStatusError: 'অ্যাকাউন্ট মুছে ফেলার অবস্থা যাচাই করা যায়নি।',
    },
  },
} as const satisfies Widen<typeof enProfileSettings>;
