/**
 * Canonical English (`en`) message catalog.
 * Serves as the compile-time schema (`Messages`) that `bn.ts` must satisfy 1-to-1.
 */

export const en = {
  common: {
    brandName: 'AI Career Mentor',
    languageSwitcher: {
      groupLabel: 'Language selection',
      bnLabel: 'বাংলা',
      enLabel: 'EN',
      switchToBangla: 'Switch language to Bangla',
      switchToEnglish: 'Switch language to English',
    },
    actions: {
      retry: 'Retry',
      cancel: 'Cancel',
      save: 'Save',
      saving: 'Saving...',
      confirm: 'Confirm',
      delete: 'Delete',
      close: 'Close',
      loading: 'Loading...',
    },
    greeting: {
      withName: 'Hello, {name}!',
      guest: 'Hello, Guest!',
    },
    userFallback: {
      account: 'Account',
      learner: 'Learner',
      admin: 'Admin',
    },
  },
  nav: {
    home: 'Home',
    signIn: 'Sign in',
    createAccount: 'Create account',
    dashboard: 'Dashboard',
    today: 'Today',
    dailyPlan: 'Daily Plan',
    progress: 'Progress',
    roadmaps: 'Roadmaps',
    roadmap: 'Roadmap',
    aiMentor: 'AI Mentor',
    mentor: 'Mentor',
    techUpdates: 'Tech Updates',
    profile: 'Profile',
    careerGoals: 'Career Goals',
    settings: 'Settings',
    accountSettings: 'Account Settings',
    signOut: 'Sign Out',
    sections: {
      main: 'MAIN',
      accountWorkspace: 'ACCOUNT & WORKSPACE',
      administration: 'ADMINISTRATION',
    },
    admin: {
      dashboard: 'Dashboard',
      adminDashboard: 'Admin Dashboard',
      users: 'Users',
      adminUsers: 'Admin Users',
      featureControls: 'Feature Controls',
      adminFeatureControls: 'Admin Feature Controls',
      auditLogs: 'Audit Logs',
      adminAuditLogs: 'Admin Audit Logs',
    },
    sidebar: {
      primarySidebarAria: 'Primary sidebar',
      primaryNavAria: 'Primary',
      toggleSidebar: 'Toggle sidebar',
      expandSidebar: 'Expand sidebar',
      collapseSidebar: 'Collapse sidebar',
      closeSidebar: 'Close sidebar',
      openSidebar: 'Open sidebar',
      lockedSuffix: '{label} (Locked)',
    },
    bottomNav: {
      ariaLabel: 'Primary Mobile Navigation',
      readySuffix: '{label} (ready)',
      restrictedSuffix: '{label} (feature restricted)',
      readySrOnly: 'Ready',
      restrictedSrOnly: 'Restricted',
    },
  },
  header: {
    quickSearch: {
      ariaLabel: 'Quick Search',
      placeholder: 'Quick Search...',
      resultsAriaLabel: 'Quick search results',
      noMatches: 'No matching workspace pages.',
    },
    notifications: {
      ariaLabel: 'Notifications',
      title: 'Notifications',
      empty: 'You are all caught up. No new notifications.',
    },
    userMenu: {
      triggerAriaLabel: 'User menu ({name})',
      menuAriaLabel: 'User profile menu',
      welcomeBack: 'Welcome back 👋!',
    },
    connectivity: {
      offline: 'You are offline. Reconnect to continue learning.',
      reconnected: 'Back online. Your connection has been restored.',
    },
  },
  footer: {
    copyright: '© 2026 AI Career Mentor',
    copyrightShort: '© 26',
    privacyPolicy: 'Privacy Policy',
  },
  validation: {
    emailRequired: 'Enter your email address.',
    emailInvalid: 'Enter a valid email address.',
    phoneRequired: 'Enter your phone number.',
    phoneInvalid: 'Enter a valid Bangladesh mobile number (e.g. 01712345678)',
    phoneDigitsOnly:
      'Enter digits only for a Bangladesh mobile number (e.g. 01712345678).',
    phoneStartWith01:
      'Bangladesh mobile numbers must start with 01 (e.g. 01712345678).',
    phonePrefix013To019:
      'Bangladesh mobile prefix must be 013–019 (e.g. 01712345678).',
    phoneMustBe11Digits:
      'Bangladesh mobile numbers must be 11 digits (e.g. 01712345678).',
    phoneMustBe11DigitsLeading0:
      'Bangladesh mobile numbers must be 11 digits with leading 0 (e.g. 01712345678).',
    identifierInvalid:
      'Enter a valid email address or Bangladesh mobile number.',
    passwordMin: 'Password must be at least {min} characters.',
    passwordMax: 'Password must be at most {max} characters.',
    passwordRequired: 'Enter your password.',
    passwordMismatch: 'Passwords do not match.',
    passwordStrength: {
      tooShort: 'Too short',
      weak: 'Weak',
      fair: 'Fair',
      good: 'Good',
      strong: 'Strong',
    },
    otpInvalid: 'Enter the 6-digit code.',
    goalMin: 'Goal must be at least {min} characters.',
    goalMax: 'Goal must be at most {max} characters.',
    fullNameControlChars: 'Full name cannot contain control characters.',
    fullNameRequired: 'Enter your full name.',
    fullNameMin: 'Full name must be at least {min} characters.',
    fullNameMax: 'Full name must be {max} characters or fewer.',
    fullNameDigitsOnly: 'Full name cannot contain only digits.',
    currentRoleControlChars: 'Current role cannot contain control characters.',
    currentRoleRequired: 'Enter your current role or profession.',
    currentRoleLength:
      'Current role must be between {min} and {max} characters.',
    educationControlChars: 'Education cannot contain control characters.',
    educationMax: 'Education must be {max} characters or fewer.',
    experienceLevelRequired: 'Select your experience level.',
    timezoneInvalid: 'Enter a valid IANA timezone (e.g. Asia/Dhaka, UTC).',
    dailyHoursInvalid:
      'Enter daily study hours between 0.5 and 12 in 0.5 increments.',
  },
  errors: {
    generic: 'Something went wrong. Please try again.',
    network: 'Network problem. Check your connection and try again.',
    fixHighlightedFields: 'Please fix the highlighted fields.',
    checkInput: 'Check your input and try again.',
    noAccountEmail: 'No account found with this email address.',
    invalidCredentials:
      'Please verify your credentials. The password entered is incorrect.',
    sessionExpired:
      'Your session has expired or details are incorrect. Please sign in again.',
    forbidden: "You don't have permission to do that.",
    notFound: 'The requested resource was not found.',
    conflict: 'This conflicts with existing data. Review and try again.',
    phoneAlreadyRegistered: 'This phone number is already registered.',
    emailAlreadyRegistered: 'This email is already registered.',
    contactAlreadyRegistered: 'This contact is already registered.',
    tooManyAttemptsLocked: 'Too many attempts. This is temporarily locked.',
    tooManyRequests: 'Too many requests. Please wait before trying again.',
    serverErrorWithRef: 'Server error. Please try again. Reference: {requestId}',
    serverError: 'Server error. Please try again shortly.',
    featureOverrides: {
      mentorDisabled:
        'AI Mentor is currently disabled for your account. Your existing conversations and 90-day chat history remain readable.',
      techUpdateDisabled:
        'Daily Technology Updates are currently turned off for your account.',
      techUpdateNotFound:
        'The requested technology update could not be found.',
    },
    m05Codes: {
      OUT_OF_SCOPE_GOAL:
        'This goal is outside what we support. AI Career Mentor covers technology careers only. Try a technology role such as "Backend developer" or "Data analyst".',
      NON_TECH_GOAL:
        'This goal is outside what we support. AI Career Mentor covers technology careers only. Try a technology role such as "Backend developer" or "Data analyst".',
      CLARIFICATION_LIMIT_REACHED:
        'The clarification limit was reached. Review the best interpretation below and confirm it.',
      GOAL_ALREADY_CONFIRMED:
        'This goal is already confirmed and its text cannot be edited. Discontinue it and create a new goal instead.',
      ROLE_MISMATCH:
        'That role is not one of the proposed options. Choose one of the suggested roles and try again.',
      ROADMAP_LIMIT_REACHED:
        'You have reached the maximum of 3 active roadmaps (3 active goals or roadmaps). Archive or discontinue an existing one before adding another.',
      SKILL_NOT_FOUND:
        'We could not find that skill. Pick one of the suggested skills or check the spelling.',
      FEATURE_DISABLED:
        'This feature is currently unavailable. Your existing goals, roadmaps, versions, and progress remain accessible.',
      INVALID_STATE_TRANSITION:
        'This action is not allowed in the current state, or this goal has already moved to a different step. Refresh to see the latest status.',
      STALE_VERSION:
        'A newer version of this roadmap exists, or this goal changed while your update was being processed. Reload the latest version before continuing.',
      RESOURCE_NOT_FOUND:
        'We could not find that item (the requested resource could not be found). It may have been removed.',
    },
    safeCodes: {
      AI_TIMEOUT:
        'AI generation timed out. Your information has been saved. Please try again.',
      AI_SERVICE_ERROR:
        'AI service is temporarily unavailable. Your information has been saved. Please try again later.',
      AI_GENERATION_FAILED:
        "We couldn't generate this right now. Your information has been saved. Please try again.",
      AI_VALIDATION_FAILED:
        'Generated output could not be verified and was discarded. Your information has been saved. Please try again.',
      AI_BUDGET_EXHAUSTED:
        'AI capacity is temporarily unavailable. Your existing roadmaps, plans, and progress remain accessible.',
      JOB_NOT_FOUND: 'This background task could not be found.',
      IDEMPOTENCY_KEY_REUSED:
        'This request key was already used for a different action. Please refresh and try again.',
      STALE_JOB_INPUT:
        'Your saved data changed before this task could complete. Please refresh and try again.',
      DRAFT_STALE:
        'Your profile or career goal changed after this draft was generated. Refresh the draft before locking.',
      STALE_VERSION:
        'A newer version of this roadmap exists. Reload the latest version before continuing.',
      LARGE_ROADMAP_CONFIRMATION_REQUIRED:
        'This roadmap exceeds 45 active topics. Confirm that you want to lock a large roadmap before continuing.',
      RESOURCE_CONFLICT:
        'A roadmap already exists for this career goal, or an active update is already in progress.',
      ROADMAP_LIMIT_REACHED:
        'You have reached the maximum of 3 active roadmaps. Archive an existing roadmap before generating a new one.',
      INVALID_STATE_TRANSITION:
        'This action is not allowed in the roadmap’s current state. Refresh to inspect the latest status.',
      RESOURCE_NOT_FOUND:
        'The requested roadmap or resource could not be found.',
      VERSION_NOT_FOUND: 'The requested roadmap version could not be found.',
      NO_OPEN_DRAFT:
        'There is no open draft for this roadmap. View the current locked version instead.',
      PROFILE_INCOMPLETE:
        'Complete your profile and confirm a career goal before generating a roadmap.',
      LEVEL_NOT_CONFIRMED:
        'Confirm your target career level (Junior, Mid, or Senior) before generating a roadmap.',
      FEATURE_DISABLED:
        'Roadmap generation is currently unavailable. Your existing roadmaps, versions, and progress remain accessible.',
      RATE_LIMIT_EXCEEDED:
        'Roadmap generation limit reached. Your existing roadmaps remain accessible. Please wait before trying again.',
      DAILY_PLAN_NOT_FOUND:
        'No Daily Plan exists for this roadmap yet. Confirm your daily study hours to create one.',
      NO_FOCUS_ROADMAP:
        'No Focus Roadmap is currently selected. Lock or set a Focus Roadmap first.',
      DAILY_PLAN_EXISTS:
        'A Daily Plan already exists for this roadmap. Use Rebuild Plan if you want to adjust daily study hours.',
      LEARNING_HOURS_REQUIRED:
        'Choose daily study hours between 0.5 and 12 hours in 0.5-hour increments before continuing.',
      ROADMAP_NOT_LOCKED:
        'This roadmap must be locked before creating or rebuilding a Daily Plan or requesting roadmap merge changes.',
      ROADMAP_ARCHIVED:
        'This roadmap is archived and read-only. Select an active locked roadmap instead.',
      MERGE_ALREADY_PROPOSED:
        'A merge proposal is already open or being generated for this roadmap. Wait for generation to finish, or review, accept, or reject the existing proposal before requesting another change.',
      MERGE_NOT_PENDING:
        'This merge proposal is no longer pending. Refresh to inspect its latest status.',
      MERGE_EXPANSION_ACK_REQUIRED:
        'The resulting roadmap is above the recommended topic limit. Confirm the acknowledgement checkbox before accepting this merge.',
      LEVEL_UNCHANGED:
        'Choose a Career Level different from your roadmap’s current target level before requesting a level change.',
      UNDO_NOT_AVAILABLE:
        'Undo is no longer available because no recent merge can be undone or post-merge learning has already started. Request a new merge proposal for further changes.',
      PLAN_ITEM_NOT_AVAILABLE:
        'This study unit is not ready for a practice quiz yet. Ensure the roadmap is locked and today’s study guide has finished preparing.',
      QUIZ_NOT_STARTED:
        'Start the practice quiz before saving or submitting answers.',
      QUIZ_NOT_SUBMITTED:
        'Submit this practice quiz first to view your graded results and feedback.',
      QUIZ_ALREADY_SUBMITTED:
        'This quiz attempt has already been submitted. View your results below.',
      NO_ANSWERS_SUBMITTED:
        'Answer at least one question—or select "I don’t know"—before submitting the quiz.',
      UNANSWERED_CONFIRMATION_REQUIRED:
        'Some questions are still unanswered. Confirm whether you want to submit anyway or go back to finish.',
      QUESTION_NOT_IN_QUIZ:
        'One or more answers did not match this quiz attempt. Refresh the quiz and try again.',
      RETRY_LIMIT_REACHED:
        'You have already completed the single retry permitted for this topic’s practice quiz.',
      REVIEW_NOT_RETRYABLE:
        'This free-response answer was recorded as a non-attempt and cannot be retried for AI review.',
      RAW_RESPONSE_EXPIRED:
        'The original free-response text has expired under the 90-day privacy retention policy and can no longer be re-evaluated.',
      CONVERSATION_NOT_FOUND:
        'This mentor conversation could not be found. Select another conversation or start a new one.',
      UNSUPPORTED_LANGUAGE:
        'Please write your message in Bangla, English, or natural Bangla-English mixed language.',
      TARGET_NOT_RATABLE:
        'This item cannot be rated with stars. Use Report issue instead where available.',
      TARGET_NOT_FOUND:
        'The item you are trying to rate or report could not be found or is no longer available.',
      REPORT_ALREADY_SUBMITTED:
        'You have already submitted a report for this item.',
      ADMIN_REQUIRED:
        'Administrator access is required to perform this action.',
      CANNOT_MODIFY_ADMIN:
        'Administrator accounts cannot be suspended or modified from this screen.',
      STATUS_UNCHANGED:
        'This account is already in the requested status. Refresh to view the latest state.',
      UNKNOWN_FEATURE:
        'The selected feature key is not recognized. Reload the feature list and try again.',
    },
  },
} as const;

type WidenStringLeaves<T> = T extends string
  ? string
  : { [K in keyof T]: WidenStringLeaves<T[K]> };

export type Messages = WidenStringLeaves<typeof en>;
