/**
 * English (`en`) slice: phase4-profile-settings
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
