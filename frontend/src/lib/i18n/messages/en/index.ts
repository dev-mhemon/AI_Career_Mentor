/**
 * Canonical English (`en`) message catalog.
 * Serves as the compile-time schema (`Messages`) that `bn.ts` must satisfy 1-to-1.
 */

import { enDashboardLearning } from './phase3-dashboard-learning';
import { enRoadmap } from './phase3-roadmap';
import { enQuizProgress } from './phase3-quiz-progress';
import { enMentorUpdatesAi } from './phase3-mentor-updates-ai';
import { enProfileSettings } from './phase4-profile-settings';
import { enAdmin } from './phase4-admin';

export const en = {
  common: {
    brandName: 'AI Career Mentor',
    skipToMainContent: 'Skip to main content',
    languageSwitcher: {
      groupLabel: 'Language selection',
      bnLabel: 'বাংলা',
      enLabel: 'EN',
      switchToBangla: 'Switch language to Bangla',
      switchToEnglish: 'Switch language to English',
    },
    themeToggle: {
      switchToDark: 'Switch to dark mode',
      switchToLight: 'Switch to light mode',
      lightLabel: 'Light',
      darkLabel: 'Dark',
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
    publicMenu: {
      openMenu: 'Open navigation menu',
      closeMenu: 'Close navigation menu',
      mobileNavAria: 'Mobile navigation',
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
      GOAL_NOT_CONFIRMED:
        'Confirm your career goal and target level before generating a roadmap.',
      LEVEL_NOT_CONFIRMED:
        'Confirm your target career level (Junior, Mid, or Senior) before generating a roadmap.',
      ROADMAP_EXISTS_FOR_GOAL:
        'A roadmap already exists for this career goal. Open the existing roadmap instead of creating a duplicate.',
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
  landing: {
    nav: {
      primaryAria: 'Primary navigation',
      features: 'Features',
      preview: 'Interactive Preview',
      howItWorks: 'How It Works',
      tracks: 'Career Tracks',
      signIn: 'Sign In',
      getStartedFree: 'Get Started Free',
    },
    hero: {
      badge: 'AI-Powered Career Intelligence & Adaptive Roadmaps',
      titlePrefix: 'Architect Your Tech Career on',
      titleHighlight: 'Verified Skill Evidence',
      description:
        'Diagnose existing, transferable, and missing skills across any technology goal. Lock a phased Junior, Mid, or Senior roadmap, execute timezone-calibrated daily plans, and track honest learning states from beginner to proficient.',
      primaryCta: 'Start Your Career Roadmap',
      secondaryCta: 'Sign In to Workspace',
      highlightsAria: 'Platform highlights',
      metric1Label: '5-Tier Gap Analysis',
      metric1Detail: 'Existing to Missing',
      metric2Label: 'Sequential Day 1..N',
      metric2Detail: 'Zero Missed-Day Skips',
      metric3Label: '4 Verified States',
      metric3Detail: 'Not Started to Proficient',
    },
    preview: {
      midLevelBadge: 'Mid Level',
      lockedBadge: 'Locked v2',
      goalSummaryAria: 'Active career goal summary',
      focusRoadmapOverline: 'Focus Roadmap',
      focusRoadmapTitle: 'Software QA & Automation Engineer',
      focusRoadmapMeta: '1 of 3 active roadmaps · Shared skills synced',
      coreProgressTitle: 'Core Progress',
      coreProgressDetail: '74% Practicing+ across Mid-level competencies',
      coreProgressAria: 'Core skill progress',
      weeklyStreakLabel: 'Weekly Streak',
      weeklyStreakValue: '5/5 days',
      scheduleLabel: 'Schedule',
      scheduleValue: 'Asia/Dhaka • 2h/day',
      canvasOverline: 'Roadmap Canvas · Sequential Day 18',
      canvasTitle: 'Milestone Execution Path',
      canvasDagBadge: 'Core & Supporting DAG',
      statePrefix: 'State: {state}',
      completionAria: '{title} completion',
      taskCompletedSr: 'Completed: ',
      taskNotCompletedSr: 'Not completed: ',
      milestone1Status: 'COMPLETED',
      milestone1Title: 'Testing Fundamentals & HTTP APIs',
      milestone1State: 'Proficient',
      milestone1Task1: 'REST contract & status code assertions',
      milestone1Task2: 'Quiz: 20 MCQs + 6 Free-Response (Good)',
      milestone2Status: 'IN PROGRESS',
      milestone2Title: 'Playwright & CI Pipeline Automation — 65%',
      milestone2State: 'Practicing',
      milestone2Task1: 'Page Object isolation & deterministic fixtures',
      milestone2Task2: 'GitHub Actions headless matrix & retry triage',
      milestone3Status: 'UPCOMING',
      milestone3Title: 'Multi-Tenant System Test Strategy',
      milestone3State: 'Not Started',
      milestone3Task1: 'Tenant isolation & RLS boundary checks',
      milestone3Task2: 'Auth lockout & rate-limit regression suite',
      mentorPanelAria: 'AI Mentor diagnostic panel',
      mentorInsightOverline: 'AI Mentor Insight',
      mentorLangBadge: 'EN / বাংলা',
      diagnosticTitle: 'Skill-Gap Diagnostic',
      gapExisting: 'Existing',
      gapStrengthen: 'Strengthen',
      gapMissing: 'Missing',
      recommendedTodayLabel: 'Recommended Today',
      recommendedTodayDuration: '45 min',
      recommendedTodayTitle: 'Flaky CI Retry Isolation Lab',
      recommendedTodayDesc:
        'Review trace-artifact patterns, then complete 20 MCQs + 5 debugging free-response prompts.',
      mentorNoteLabel: 'Mentor Note',
      mentorNoteBody:
        'তোমার API contract testing ভিত্তি শক্ত—আজ CI retry isolation অনুশীলন করে উত্তরগুলো জমা দাও।',
    },
    features: {
      overline: 'Core Capabilities',
      heading: 'Precision Architecture for Real Technical Growth',
      subheading:
        'Every workflow connects diagnostic skill gaps, timezone-aware study slots, rubric-checked practice, and bilingual mentoring.',
      card1Badge: 'Diagnostic Engine',
      card1Title: 'Honest Skill-Gap Diagnostics',
      card1DescPrefix:
        'Maps your background against target role depth (Junior, Mid, Senior) across Existing, Transferable, Refresh, Strengthen, and Missing skills—supporting explicit',
      card1DescSuffix: 'for complete beginners without creating fake baselines.',
      card1ChartTitle: 'Current Baseline vs Target Role Requirement',
      card1BaselineLegend: 'Baseline',
      skillSystemDesign: 'System Design',
      skillTestingQa: 'Testing & QA',
      card1TargetLegend: 'Target',
      card2Badge: 'Daily Pacing',
      card2Title: 'Timezone & Schedule Calibration',
      card2DescPrefix: 'Converts your locked roadmap into sequential',
      card2DescSuffix:
        'units calibrated to your local timezone and daily hours. Missed calendar days never skip lessons or alter history.',
      card2DailyBadge: '120 mins/day',
      slot1Time: '45m',
      slot1Title: 'Concept Study & Official Docs',
      slot1Meta: 'Day 18 · Focus Topic',
      slot2Time: '45m',
      slot2Title: '20 MCQs + Short Free-Response',
      slot2Meta: 'Basic / Application / Analysis',
      slot3Time: '30m',
      slot3Title: 'AI Practice Review & Mentor Q&A',
      slot3Meta: 'Rubric Feedback & Retry',
      card3Badge: 'Zero Fake Inflation',
      card3Title: 'Evidence-Based Skill Progress',
      card3DescPrefix: 'Progression from beginner through',
      card3DescHighlight: 'Proficient',
      card3DescSuffix:
        'is earned from 20-MCQ + free-response quizzes and rubric AI Practice Review—never single-threshold tricks or job guarantees.',
      ladder1State: 'Not Started',
      ladder1Note: 'Beginner None or unstarted topic',
      ladder2State: 'Learning',
      ladder2Note: 'Self-reported context or active study',
      ladder3State: 'Practicing',
      ladder3Note: 'Quiz submissions & rubric attempts',
      ladder4State: 'Proficient',
      ladder4Note: 'Repeated strong evidence at target level',
      card4Badge: 'Global + Bangladesh Context',
      card4Title: 'Bilingual & Regional Career Context',
      card4DescPrefix:
        'Tailored guidance for both global remote engineering roles and Bangladesh technology teams. Enter goals, quiz answers, and AI Mentor questions naturally in English, বাংলা, or mixed language—with source-cited Daily Tech Updates and',
      card4DescSuffix: 'SMS OTP support.',
      card4LangMixed: 'Bangla-English Mixed',
      card4RegionalTitle: 'Regional & Ecosystem Grounding',
      card4RegionalItem1: 'Global remote & Bangladesh market notes',
      card4RegionalItem2: 'Email, +880 Phone, Google & Facebook auth',
      card4RegionalItem3: 'Official docs & release-note tech updates',
    },
    pipeline: {
      overline: '4-Stage Pipeline',
      heading: 'How Career Intelligence Turns Goals into Daily Mastery',
      subheading:
        'A deterministic flow where you confirm every career goal, lock every roadmap change, and earn verified progress step by step.',
      stagePrefix: 'Stage {step}',
      outputPrefix: 'Output: {deliverable}',
      stage1Title: 'Baseline Calibration',
      stage1Desc:
        'Set your current role, experience level, IANA timezone, daily study hours, and existing skills—or select explicit "None" if starting from zero.',
      stage1Deliverable: 'Timezone + Hours + Skill Profile',
      stage2Title: 'Gap Analysis & Architecture',
      stage2Desc:
        'Describe any tech goal in English or বাংলা. Resolve ambiguity in ≤2 AI clarification rounds, confirm Junior/Mid/Senior level, and Lock your phased roadmap.',
      stage2Deliverable: 'Locked DAG Roadmap (Core / Supporting)',
      stage3Title: 'Daily Paced Execution',
      stage3Desc:
        'Follow sequential Day 1..N units on Today. Missed calendar days never skip content—complete study notes, sources, 20 MCQs, and short free-response prompts.',
      stage3Deliverable: 'Sequential Daily Study & Quiz Log',
      stage4Title: 'Progress Verification',
      stage4Desc:
        'Inspect rubric-based AI Practice Review feedback, track explainable skill-state shifts, reuse shared skills across ≤3 roadmaps, or evolve via diff-reviewed Merge + Undo.',
      stage4Deliverable: 'Explainable Evidence & Merge History',
    },
    tracks: {
      overline: 'Career Tracks & Personas',
      heading: 'Built for Every Technical Starting Point',
      description:
        'Whether you are starting from zero or maintaining up to three active roadmaps across specializations, dynamic goal resolution maps your exact role without hardcoded list limits.',
      persona1Title: 'Complete Beginners & Students',
      persona1Detail:
        'Explicit "None" skill toggle, Core-first ordering, zero fake prerequisites.',
      persona2Title: 'Career Switchers & Self-Taught',
      persona2Detail:
        'Transferable & Refresh gap tags turn scattered learning into one sequence.',
      persona3Title: 'Advancing Mid & Senior Engineers',
      persona3Detail:
        'Up to 3 active roadmaps with Shared Skill carryover and Merge level upgrades.',
      scopeHeading: 'Technology Tracks Inside MVP Scope',
      defineCustomGoal: 'Define custom goal',
      scopeDescription:
        'Covers roles across software, testing, systems, cloud, security, mobile, data, and applied AI engineering.',
      tracksAria: 'Supported technology career tracks',
      trackList: {
        sqa: 'Software QA & SDET',
        frontend: 'Frontend Development',
        backend: 'Backend Development',
        fullstack: 'Full-Stack Engineering',
        devops: 'DevOps & SRE',
        cloud: 'Cloud Engineering',
        cybersecurity: 'Cybersecurity',
        mobile: 'Mobile Development',
        data: 'Data Engineering',
        ai: 'AI / LLM Engineering',
      },
    },
    cta: {
      badge: 'OPEN SELF-REGISTRATION • NO INVITE CODE REQUIRED',
      heading: 'Build Your Career Roadmap With Verified Direction',
      description:
        'Create an account with Email, Bangladesh +880 Phone, Google, or Facebook. Lock your first roadmap, calibrate your daily hours, and let practice evidence guide your growth.',
      guaranteesAria: 'Core workspace guarantees',
      highlight1: 'Instant Email & +880 Phone OTP',
      highlight2: 'Personalized Daily Study Slots',
      highlight3: 'Honest Readiness Scoring',
      quickStartTitle: 'Get started in under 2 minutes',
      freeAccessBadge: 'Free baseline access',
      signInExisting: 'Sign In to Existing Account',
      channelEmail: 'Email',
      channelPhone: '🇧🇩 +880 Phone',
    },
    footer: {
      tagline:
        'Personal AI-powered technology career mentor combining skill-gap diagnostics, locked roadmaps, timezone-calibrated daily study, and evidence-backed practice review.',
      platformHeading: 'Platform',
      workspaceHeading: 'Workspace',
      getStarted: 'Get Started',
      signIn: 'Sign In',
      resetPassword: 'Reset Password',
      trustHeading: 'Trust & Guardrails',
      trust1: 'Open registration, zero invite codes',
      trust2: 'Private mentor & practice isolation',
      trust3: 'Zero empty employment guarantees',
      trust4: 'Full user-initiated account deletion',
      copyrightAllRights: '© 2026 AI Career Mentor. All rights reserved.',
      languageNote: 'English · বাংলা · Mixed Language · Mobile-Responsive PWA',
    },
  },
  privacy: {
    navAria: 'Privacy policy navigation',
    overline: 'Legal & Data Protection',
    title: 'Privacy Policy',
    lastUpdatedPrefix: 'Last updated:',
    lastUpdatedDate: 'November 26, 2026',
    introPrefix: 'This Privacy Policy explains how',
    introSuffix:
      'collects, uses, stores, protects, and deletes your personal information when you visit our website, create an account, sign in using Email, Phone OTP, Google Sign-In, or Facebook Login, or use our personalized career roadmap, daily study plan, quiz, and AI mentor features.',
    sectionsAria: 'Policy sections',
    link1: 'Information We Collect',
    link2: 'How We Use Information',
    link3: 'Third-Party Services',
    link4: 'Cookies & Sessions',
    link5: 'Retention & Data Deletion',
    link6: 'Your Rights & Contact',
    s1Title: '1. Information We Collect',
    s1Intro:
      'We collect only the information needed to authenticate your account, personalize your structured learning path, and keep the platform secure:',
    s1Item1Title: 'Account & Authentication Data:',
    s1Item1BeforeFb:
      'Your email address, mobile phone number (for SMS one-time passcode verification), account verification status, and basic profile information supplied when you choose to sign in with third-party OAuth providers—specifically',
    s1Item1Between: 'and',
    s1Item1AfterGoogle:
      '(such as your name, email address if permitted, and provider-scoped account ID). Passwords are handled securely by our authentication service and are never stored in plaintext.',
    s1Item2Title: 'Learning & Profile Data:',
    s1Item2Body:
      'Your career goals, target role levels, self-reported skill levels (including explicit beginner selections), timezone and daily study-hour preferences, generated and locked career roadmaps, daily study plans, quiz attempts and responses, practice reviews, and AI mentor conversation history.',
    s1Item3Title: 'Technical & Security Data:',
    s1Item3Body:
      'Essential session cookies, IP address, and basic HTTP request metadata used strictly for authentication, session integrity, rate limiting, and abuse prevention.',
    s2Title: '2. How We Use Your Information',
    s2Intro:
      'We use the information we collect exclusively to deliver and protect AI Career Mentor:',
    s2Item1:
      'Authenticating your account, linking chosen OAuth sign-in methods (Facebook Login or Google Sign-In), and verifying your email address or phone number.',
    s2Item2:
      'Generating personalized skill-gap diagnostics, phased career roadmaps, timezone-calibrated daily study plans, quizzes, practice feedback, and AI mentor responses in English or Bangla.',
    s2Item3:
      'Tracking your learning progress, skill state transitions, and roadmap history across your workspace.',
    s2Item4:
      'Protecting accounts and infrastructure against brute-force attempts, automated abuse, and unauthorized access.',
    s3Title: '3. Third-Party Services & Data Sharing',
    s3BannerBold: 'We do not sell your personal data.',
    s3BannerBody:
      'Your private learning records, quiz responses, and AI mentor conversations are isolated to your account and are never sold to data brokers or advertisers.',
    s3Intro:
      'To operate AI Career Mentor reliably, we rely on a limited set of infrastructure and service providers that process data only on our behalf:',
    s3Item1Title: 'Authentication & Database Hosting:',
    s3Item1Body:
      'Managed authentication and PostgreSQL database infrastructure (Supabase) to store accounts and tenant-isolated learning records securely.',
    s3Item2Title: 'OAuth Identity Providers:',
    s3Item2Body:
      'Meta (Facebook Login) and Google (Google Sign-In), solely when you initiate sign-in or account linking through those providers.',
    s3Item3Title: 'AI Content Processing:',
    s3Item3Body:
      'Configured AI model services used to generate personalized roadmaps, study guidance, quiz evaluations, and mentor answers.',
    s3Item4Title: 'SMS & Email Verification Delivery:',
    s3Item4Body:
      'Transactional SMS and email providers used solely to deliver one-time verification and password-recovery codes.',
    s3Item5Title: 'Security & Rate-Limiting Cache:',
    s3Item5Body:
      'Short-lived abuse-control and idempotency storage using hashed identifiers (never storing raw OTP codes or passwords).',
    s4Title: '4. Cookies & Session Management',
    s4BodyPrefix:
      'AI Career Mentor uses essential authentication, OAuth PKCE callback, and session-preference cookies to keep you signed in securely, validate third-party sign-in callbacks (Facebook Login or Google Sign-In), and respect your “Keep Signed In” preference. Cookies are protected with',
    s4BodyRestrictions: 'restrictions (',
    s4BodyOr: 'or',
    s4BodyAttributes: 'attributes over HTTPS in production, and',
    s4BodySuffix:
      'on server-only verification cookies where browser script access is not required (standard Supabase authentication session and remember-me preference cookies remain readable by our browser client to maintain your session). We do not set third-party advertising or cross-site behavioral tracking cookies.',
    s5Title: '5. Data Retention & User Data Deletion',
    s5Intro:
      'We retain your account profile, career roadmaps, and learning progress while your account remains active and until you delete your account. Raw free-response quiz text and AI mentor messages are subject to a 90-day retention window (expired items are no longer surfaced in the product and are eligible for periodic database cleanup where scheduled), and operational AI request logs are subject to a 30-day retention window and periodic cleanup, or removed when your account is deleted.',
    s5OptionATitle: 'Option A: Delete Your Account Directly In-App',
    s5OptionAIntro:
      'Active users—as well as suspended users who have a verified contact and can sign in—can permanently delete their AI Career Mentor account and associated personal data directly inside the application:',
    s5OptionAStep1Before: 'Sign in to',
    s5OptionAStep1Middle: 'and navigate to',
    s5OptionAStep1Path: 'Settings → Account Deletion',
    s5OptionAStep1After: '.',
    s5OptionAStep2Before: 'Select',
    s5OptionAStep2Button: 'Delete Account',
    s5OptionAStep2After:
      'and complete the re-authentication confirmation step.',
    s5OptionAStep3:
      'Our account deletion workflow revokes active sessions and permanently removes your account profile, linked OAuth identities, career roadmaps, study plans, quiz records, and AI mentor conversations.',
    s5OptionAFallbackBefore:
      'If your account is suspended without a verified contact or you are otherwise unable to sign in to reach',
    s5OptionAFallbackSettings: 'Settings',
    s5OptionAFallbackMiddle: ', email',
    s5OptionAFallbackAfter:
      'and we will process your permanent deletion request.',
    s5OptionBTitle:
      'Option B: Facebook Login Users (Revoking Access & Deletion Requests)',
    s5OptionBIntro:
      'If you signed in with Facebook, you can disconnect AI Career Mentor from your Facebook account at any time:',
    s5OptionBStep1Before: 'Open your Facebook account and go to',
    s5OptionBStep1Path:
      'Settings & Privacy → Settings → Apps and Websites',
    s5OptionBStep1After: '.',
    s5OptionBStep2Before: 'Locate',
    s5OptionBStep2Middle: 'and choose',
    s5OptionBStep2Remove: 'Remove',
    s5OptionBStep2After: 'to revoke app permissions.',
    s5OptionBStep3Before:
      'To permanently delete all data stored inside AI Career Mentor, either use',
    s5OptionBStep3Path: 'Settings → Account Deletion',
    s5OptionBStep3Middle: 'in the app or email',
    s5OptionBStep3After:
      'with the email address associated with your account (or your Facebook App-Scoped User ID) so we can verify and complete deletion promptly.',
    s6Title: '6. Your Rights & Contact Information',
    s6Para1:
      'Depending on your jurisdiction, you have the right to access the personal data we hold about you, update or correct inaccurate profile and learning details in your Settings, revoke third-party OAuth permissions, and request permanent deletion of your account and personal data.',
    s6Para2:
      'We may update this Privacy Policy from time to time to reflect product or legal changes. Any updates will be posted on this page with a revised “Last updated” date.',
    s6Para3Before:
      'If you have questions about this Privacy Policy or wish to submit a privacy or data deletion request, please contact us at',
    s6Para3After: '.',
    backToHome: 'Back to Home',
  },
  auth: {
    layout: {
      tagline: 'Your personal guide to a structured learning path.',
    },
    common: {
      emailTab: 'Email',
      phoneTab: 'Phone',
      emailLabel: 'Email',
      emailAddressLabel: 'Email Address',
      emailPlaceholder: 'Enter your email',
      phoneLabel: 'Phone Number',
      phoneHint: 'Bangladesh mobile, e.g. 01XXXXXXXXX',
      phonePlaceholder: '01XXXXXXXXX',
      passwordLabel: 'Password',
      passwordPlaceholder: 'Password',
      orDivider: 'or',
      accountDeletedToast: 'Your account has been permanently deleted.',
      verificationCodeSentToast: 'Verification code sent.',
      didNotReceiveCode: "Didn't receive a code?",
      resendCode: 'Resend code',
      resendCodeIn: 'Resend code in {countdown}',
      sending: 'Sending…',
      resendCooldownAria: 'Resend code cooldown status',
      resendCooldownStartedSr:
        'Verification code cooldown started. You must wait until the timer finishes before resending a code.',
      resendCooldownReadySr: 'You can now resend the verification code.',
    },
    login: {
      heading: 'Sign In',
      subheading: 'Welcome back. Continue your learning path.',
      methodAria: 'Sign-in method',
      panelEmailAria: 'Sign in with Email',
      panelPhoneAria: 'Sign in with Phone',
      keepSignedIn: 'Keep Signed In',
      forgotPasswordLink: 'Forgot password?',
      unverifiedRedirectAlert:
        'Your contact is not verified yet. Taking you to verification…',
      submitButton: 'Sign In',
      submittingButton: 'Signing in…',
      noAccountPrompt: "Don't have an account?",
      signUpLink: 'Sign up',
      oauthFailedError: 'Authentication failed. Please try again.',
      syncFailedError:
        'Account synchronization failed. Please contact support.',
      resetSuccessMessage:
        'Password reset successfully. Please sign in with your new password.',
      passwordUpdatedToast: 'Password updated.',
      emailVerifiedMessage: 'Email verified successfully. Please sign in.',
    },
    register: {
      heading: 'Create Account',
      subheading: 'Start with your email or Bangladesh mobile number.',
      methodAria: 'Sign-up method',
      panelEmailAria: 'Register with Email',
      panelPhoneAria: 'Register with Phone',
      confirmPasswordLabel: 'Confirm Password',
      confirmPasswordPlaceholder: 'Confirm password',
      privacyConsentPrefix: 'I agree to the',
      privacyConsentLink: 'privacy policy',
      privacyConsentSuffix: '',
      privacyConsentRequired:
        'You must agree to the privacy policy to continue.',
      signInInstead: 'Sign in instead',
      submitButton: 'Create Account',
      submittingButton: 'Creating account…',
      haveAccountPrompt: 'Already have an account?',
      signInLink: 'Sign in',
    },
    verify: {
      heading: 'Verify Account',
      subheading: 'Enter the verification code to activate your account.',
      invalidLinkAlert:
        'Invalid verification link. Please go back and try again.',
      backToSignIn: 'Back to sign in',
      instructionEmailMasked:
        'Enter the verification code sent to {masked}.',
      instructionEmailGeneric:
        'Enter the verification code sent to your email.',
      instructionPhoneMasked:
        'Enter the verification code sent to {masked} via SMS.',
      instructionPhoneGeneric:
        'Enter the verification code sent to your phone via SMS.',
      draftExpiredEmail:
        'Verification draft expired. Please re-enter your email.',
      draftExpiredPhone:
        'Verification draft expired. Please re-enter your phone number.',
      submitButton: 'Verify Code',
      submittingButton: 'Verifying…',
      resendFailedError:
        'Failed to resend verification code. Please try again.',
    },
    forgotPassword: {
      heading: 'Reset Password',
      subheading:
        "Enter your email or phone number and, if an account matches, we'll send a 6-digit verification code to reset your password.",
      methodAria: 'Recovery method',
      panelEmailAria: 'Recover via Email',
      panelPhoneAria: 'Recover via Phone',
      storageUnavailableError:
        'Browser session storage is unavailable. Enable storage or exit private mode to continue resetting your password.',
      submitButton: 'Send Reset Code',
      submittingButton: 'Sending code…',
      resendAvailableInPrefix: 'Resend available in',
      cooldownAria: 'Reset code cooldown status',
      cooldownStartedSr:
        'Reset code cooldown started. You must wait until the timer finishes before requesting a new code.',
      cooldownReadySr: 'You can now request a password reset code.',
      rememberPasswordPrompt: 'Remember your password?',
      signInLink: 'Sign in',
    },
    resetPassword: {
      heading: 'Set New Password',
      subheading:
        'Enter the 6-digit verification code you received and choose a new password.',
      expiredHeading: 'Reset session expired',
      expiredSubheading: 'Request a new verification code to continue.',
      requestNewCode: 'Request a new code',
      checkingSessionAria: 'Checking reset session',
      expiredDuringSubmitAlert:
        'Your reset session expired. Request a new code to try again.',
      codeSentToPrefix: 'Reset code sent to:',
      changeContactLink: 'Change',
      codeLabel: '6-Digit Verification Code',
      newPasswordLabel: 'New Password',
      newPasswordPlaceholder: 'New password',
      confirmNewPasswordLabel: 'Confirm New Password',
      confirmNewPasswordPlaceholder: 'Confirm new password',
      submitButton: 'Set New Password',
      submittingButton: 'Resetting password…',
    },
    oauth: {
      continueWithGoogle: 'Continue with Google',
      connectingToGoogle: 'Connecting to Google…',
      continueWithFacebook: 'Continue with Facebook',
      connectingToFacebook: 'Connecting to Facebook…',
      continueAs: 'Continue as {name}',
      withProviderSr: 'with {provider}',
      initiateFailedError:
        'Failed to initiate OAuth login. Please try again.',
    },
    passwordStrength: {
      helperText:
        'Must be at least 8 characters. Mixed with uppercase, lowercase, numbers, and symbols is stronger.',
      strengthPrefix: 'Strength:',
    },
    actions: {
      noAccountPhone: 'No account found with this phone number.',
      noAccountEmail: 'No account found with this email address.',
      unableToReachServerLater:
        'Unable to reach the server. Please try again later.',
      unableToReachServer: 'Unable to reach the server. Please try again.',
      emailRateLimited:
        'Email delivery is temporarily rate-limited. Please try again later.',
      smsRateLimited:
        'SMS delivery is temporarily rate-limited. Please try again later.',
      unableToSendCode:
        'Unable to send verification code. Please try again.',
      failedToSendCodeLater:
        'Failed to send verification code. Please try again later.',
      emailAndPasswordRequired: 'Email and password are required.',
      failedToEstablishSession: 'Failed to establish session.',
      verifyBeforeLogin: 'Please verify your contact before logging in.',
      unexpectedLoginError: 'An unexpected error occurred during login.',
      allFieldsRequired: 'All fields are required.',
      privacyConsentRequired: 'Privacy consent is required.',
      unexpectedRegistrationError:
        'An unexpected error occurred during registration.',
      invalidVerificationRequest: 'Invalid verification request.',
      invalidVerificationChannel: 'Invalid verification channel.',
      unexpectedVerificationError:
        'An unexpected error occurred during verification.',
      unexpectedResendError:
        'An unexpected error occurred while resending verification.',
      oauthMissingRedirect:
        'Failed to initiate OAuth login. Missing redirect URL.',
      unexpectedOAuthError:
        'An unexpected error occurred during OAuth login.',
      emailOrPhoneRequired: 'Email or phone is required.',
      unexpectedRecoveryError:
        'An unexpected error occurred while requesting password recovery.',
      identifierRequiredRestart:
        'Identifier is required. Please restart password recovery.',
      enterSixDigitCode: 'Enter a six-digit verification code.',
      passwordUpdatedSetupFinishing:
        'Password was updated, but account setup is still finishing. Do not resubmit the reset code; wait a moment or contact support.',
      unexpectedResetError:
        'An unexpected error occurred while resetting password.',
      sessionRequiredLinkIdentity:
        'Authentication session is required to link an identity.',
      sessionExpiredSignInAgain:
        'Authentication session expired. Please sign in again.',
      linkIdentityMissingRedirect:
        'Failed to initiate identity linking. Missing redirect URL.',
      unexpectedLinkIdentityError:
        'An unexpected error occurred while linking identity.',
      phoneRequired: 'Phone number is required.',
      emailRequired: 'Email is required.',
      sessionRequiredAddContact:
        'Authentication session is required to add a contact.',
      alreadyVerifiedContact: 'Account already has a verified contact.',
      unexpectedAddContactError:
        'An unexpected error occurred while adding contact.',
      sessionExpiredShort: 'Session expired. Please sign in again.',
      confirmationMustEqualDelete: 'Confirmation must equal DELETE.',
      incorrectPassword: 'Incorrect password.',
      verifyContactBeforeDelete:
        'Verify an email or phone number before deleting your account.',
      deletionAlreadyInProgress: 'Deletion request already in progress.',
      unableToDeleteAccount: 'Unable to delete account. Please try again.',
      validDeletionReceiptRequired:
        'Valid deletion receipt token is required.',
      networkErrorDeletionStatus:
        'Network error while checking deletion status.',
      unableToVerifyDeletionStatus:
        'Unable to verify account deletion status.',
    },
  },
  onboarding: {
    layout: {
      goToDashboard: 'Go to Dashboard',
    },
    steps: {
      step1Label: '1. Profile',
      step1Title: 'Profile Setup',
      step2Label: '2. Skills',
      step2Title: 'Skills',
      step3Label: '3. Preferences',
      step3Title: 'Learning Preferences',
      step4Label: '4. Career Goal',
      step4Title: 'Career Goal',
      step5Label: '5. Confirm Role',
      step5Title: 'Clarify & Confirm',
    },
    common: {
      back: 'Back',
      cancel: 'Cancel',
      saveAndNext: 'Save & Next',
      goToDashboard: 'Go to Dashboard',
    },
    profile: {
      heading: 'Complete Your Profile',
      descriptionPrefix:
        'Tell us who you are and your current experience level. Fields marked with',
      asteriskSr: 'an asterisk',
      descriptionSuffix: 'are required.',
      loadErrorTitle: 'Could not load saved profile',
      draftRestored:
        'Draft restored — your unsaved edits are loaded for this session.',
      profileUpdatedToast: 'Profile updated successfully.',
      profileSavedToast: 'Profile saved.',
      fullNameLabel: 'Full Name',
      fullNamePlaceholder: 'Enter your full name',
      emailLabel: 'Email Address',
      emailPlaceholder: 'Enter your email',
      phoneLabel: 'Phone Number',
      phonePlaceholder: '01XXXXXXXXX',
      verifiedBadge: 'Verified',
      contactHelper:
        'Provide at least one contact method (email or phone).',
      contactRequiredError:
        'Enter a valid email address or phone number.',
      educationLabel: 'Education (Optional)',
      educationPlaceholder: 'e.g. BSc in CSE, Diploma in Engineering',
      currentRoleLabel: 'Current Role / Profession',
      currentRolePlaceholder:
        'e.g. Student, Frontend Developer, QA Engineer',
      experienceLevelLabel: 'Experience Level',
      experienceSelectPlaceholder: 'Select your experience level',
      experienceBeginner: 'Beginner — Complete newcomer or student',
      experienceJunior: 'Junior — Early-career developer (0–2 years)',
      experienceMid: 'Mid-Level — Solid hands-on experience (2–5 years)',
      experienceSenior: 'Senior — Experienced engineer or lead (5+ years)',
      saveChanges: 'Save Changes',
      savingChanges: 'Saving changes...',
      savingProfile: 'Saving profile...',
    },
    skills: {
      heading: 'Your Skills',
      description:
        'Add the technology skills you already have, or confirm that you are starting from zero. You are never blocked for being a beginner.',
      noneToggleLabel: 'No prior technical skills',
      noneToggleDescription:
        'Choose this if you are a complete beginner. No skills are created for you.',
      addSkillLabel: 'Add a skill',
      addAtLeastOneHint: '(Add at least one skill)',
      comboboxPlaceholder:
        'Search or type a skill (e.g., React, SQL, Python)',
      comboboxSecondaryPlaceholder: 'Add another skill...',
      selectedListAria: 'Your skills',
      listboxAria: 'Skill suggestions',
      emptyMessage: 'No matching skill',
      unrecognizedSkill: '“{skill}” is not a recognized skill.',
      dismiss: 'Dismiss',
      clarificationAria: 'Skill clarification',
      forInputPrefix: 'For “{input}”:',
      suggestedSkillsHeading: 'Suggested skills',
      enterSkillNameError: 'Enter a skill name.',
      skillNameMaxError:
        'Skill names can be at most {max} characters.',
      maxSkillsError:
        'You can add up to {max} skills. Remove a skill before adding another.',
      duplicateSkillError: 'That skill is already in your list.',
      removedNotice: 'Removed {label}.',
      addedNotice: 'Added {label}.',
      savedAliasNotice: 'Saved your meaning for “{input}”.',
      skillsUpdatedToast: 'Skills updated.',
      saveSkills: 'Save Skills',
      savingSkills: 'Saving skills...',
    },
    preferences: {
      heading: 'How do you like to learn?',
      description:
        'Pick the style that fits you best. You can change it later.',
      groupAria: 'Learning preference',
      readingTitle: 'Reading',
      readingDesc: 'Learn from docs, articles and written explanations.',
      handsOnTitle: 'Hands-on',
      handsOnDesc: 'Learn by building, experimenting and practicing.',
      visualTitle: 'Visual',
      visualDesc:
        'Learn from diagrams, walkthroughs and visual material.',
      mixedTitle: 'Mixed',
      mixedDesc: 'A balanced blend of reading, practice and visuals.',
      chooseOnePrompt: 'Choose one option to continue.',
      preferencesUpdatedToast: 'Learning preferences updated.',
      savePreferences: 'Save Preferences',
      saving: 'Saving...',
    },
    goal: {
      heading: 'What is your career goal?',
      description:
        'Choose or describe the technology role you want to work toward.',
      fieldLabel: 'Career goal',
      placeholder: 'Select or type a role',
      toggleSuggestionsAria: 'Toggle role suggestions',
      suggestionsListboxAria: 'Suggested technology roles',
      selectRoleError: 'Select a role',
      dailyHoursLabel: 'Preferred Daily Hours',
      dailyHoursPlaceholder: 'e.g. 2',
      targetLevelLabel: 'Target career level',
      targetLevelPlaceholder: 'Select level',
      targetLevelError: 'Select your target career level.',
      levelJunior: 'Junior',
      levelMid: 'Mid',
      levelSenior: 'Senior',
      analyzeButton: 'Analyze Goal',
      analyzingButton: 'Analyzing your goal...',
      analyzingSr:
        'Analyzing your goal. This usually takes a few seconds.',
      outOfScopeTitle: 'Technology goals only',
      outOfScopeSuffix:
        ' Pick one of the example roles above or describe a technology role in your own words.',
      limitReachedTitle: 'Goal limit reached',
      manageGoalsAction: 'Manage your goals',
      goalNoun: 'Goal',
      answerNoun: 'Answer',
      unsupportedCharsError:
        '{noun} contains characters that are not supported.',
      enterNounError: 'Enter your {nounLower}.',
      minCharsError: '{noun} must be at least {min} characters.',
      maxCharsError: '{noun} must be at most {max} characters.',
    },
    clarify: {
      backToGoal: 'Back to goal',
      missingHeading: 'Clarify & Confirm',
      missingError: 'We could not load this goal.',
      missingBody:
        'Go back and submit your goal again, or open your Career Profile to see saved goals.',
      openCareerProfile: 'Open Career Profile',
      clarifyingHeading: 'One quick question',
      goalBadgePrefix: 'Goal:',
      roundBadge: 'Round {round} of {max}',
      defaultQuestion:
        'Tell us a little more about the role you want.',
      yourAnswerLabel: 'Your answer',
      characterCount: '{count} / {max} characters',
      submitAnswer: 'Submit Answer',
      submittingAnswer: 'Analyzing your answer...',
      confirmHeading: 'Confirm your role',
      confirmCappedDescription:
        'This is the best interpretation of your goal. Please confirm it or choose an alternative.',
      confirmFallbackNote: 'Closest technology tracks for “{goal}”:',
      yourChoiceBadge: 'Your choice',
      suggestedBadge: 'Suggested',
      roleOptionsAria: 'Career role options',
      noMatchingRoleAlert:
        'We could not find a matching role for this goal. Go back and reword it.',
      targetLevelLabel: 'Target career level',
      targetLevelPlaceholder: 'Select level',
      targetLevelError: 'Select your target career level before confirming.',
      targetLevelHint:
        'Review or adjust the target career level for your roadmap before confirming.',
      suggestedLevelBadge: 'AI suggested: {level}',
      confirmRoleButton: 'Confirm Role',
      confirmingButton: 'Confirming...',
      confirmedHeading: 'Goal confirmed',
      confirmedRoleLabel: 'Confirmed role',
      confirmedLevelLabel: 'Target level',
      confirmedBodyWithRole:
        '“{goal}” is confirmed as {role}. Generate your personalized roadmap draft now, or manage your goals in Career Profile.',
      confirmedBodyWithRoleAndLevel:
        '“{goal}” is confirmed as {role} ({level}). Generate your personalized roadmap now or skip to your dashboard.',
      confirmedBodyWithLevelOnly:
        '“{goal}” is confirmed at the {level} level. Generate your personalized roadmap now or skip to your dashboard.',
      confirmedBodyWithoutRole:
        '“{goal}” is confirmed. Generate your personalized roadmap draft now, or manage your goals in Career Profile.',
      skipToDashboard: 'Skip to Dashboard',
      existingRoadmapTitle: 'Roadmap already exists for this goal',
      existingRoadmapBody:
        'A roadmap is already linked to this confirmed career goal. Open it directly instead of generating a duplicate.',
      openExistingRoadmap: 'Open Existing Roadmap',
      openRoadmaps: 'Open Roadmaps',
      resumingJobNotice: 'Resuming your in-progress roadmap generation.',
      jobUnavailableTitle: 'Generation task unavailable',
      jobUnavailableMessage:
        'We could not verify or resume this roadmap generation task. Your confirmed career goal is preserved — you can start a fresh generation below or open Roadmaps.',
      goToCareerProfile: 'Go to Career Profile',
      discontinuedHeading: 'Goal discontinued',
      discontinuedBody:
        '“{goal}” was discontinued and can no longer be changed.',
    },
    actions: {
      unableToLoadProfile:
        'Unable to load saved profile details. Please retry before saving.',
      unableToLoadLearningSettings:
        'Unable to reach the server to load learning settings. Please retry before saving.',
      enterValidEmailOrPhone:
        'Enter a valid email address or phone number.',
      beginnerModeOnlyForBeginner:
        'Complete Beginner mode is only available when Experience Level is Beginner.',
      authSessionRequired:
        'Authentication session is required. Please sign in again.',
      partialSaveMetadataError:
        'Your role and study schedule were saved, but we could not save your name or contact details. Please try again.',
      profileSavedSuccess: 'Profile saved successfully.',
      unableToReachServer: 'Unable to reach the server. Please try again.',
      unexpectedProfileSaveError:
        'An unexpected error occurred while saving your profile.',
      timezoneRequired: 'Timezone is required.',
      timezoneInvalid:
        'Please enter a valid IANA timezone (e.g. Asia/Dhaka, UTC).',
      dailyHoursRangeError:
        'Preferred daily hours must be between 0.5 and 12 in 0.5-hour increments.',
      authSessionExpired:
        'Authentication session expired. Please sign in again.',
      learningSettingsSavedSuccess: 'Learning settings saved successfully.',
      unexpectedLearningSettingsError:
        'An unexpected error occurred while saving your learning settings.',
    },
  },
  ui: {
    errorPages: {
      title: 'Something went wrong',
      description:
        'An unexpected error occurred. Your data is safe. Try again.',
      criticalDescription: 'A critical error occurred. Try again.',
      reference: 'Reference: {digest}',
      tryAgain: 'Try again',
      notFoundTitle: 'Page not found',
      notFoundDescription: 'That page does not exist or has moved.',
      goHome: 'Go home',
    },
    alert: {
      retry: 'Retry',
      tryAgainInPrefix: 'Try again in',
      cooldownCompleteSr: 'Cooldown complete. You can try again now.',
    },
    toast: {
      dismissAria: 'Dismiss notification',
    },
    modal: {
      closeDialogAria: 'Close dialog',
      defaultDialogAria: 'Dialog',
      cancel: 'Cancel',
      confirm: 'Confirm',
      save: 'Save',
      delete: 'Delete',
      sendReport: 'Send report',
      hoursPerWeekLabel: 'Hours per week',
      hoursPerWeekHint: 'Between 1 and 168.',
      reportWhatWentWrongLabel: 'What went wrong?',
      typeLiteralToConfirmLabel: 'Type {literal} to confirm',
    },
    input: {
      otpDigitAria: 'Digit {index} of 6',
      passwordPlaceholder: 'Password',
      showPasswordAria: 'Show password',
      hidePasswordAria: 'Hide password',
    },
    datePicker: {
      selectDatePlaceholder: 'Select date',
      chooseDateAria: 'Choose date',
      calendarWithLabelAria: '{label} calendar',
      previousMonthAria: 'Previous month',
      nextMonthAria: 'Next month',
      todayUtc: 'Today (UTC)',
      clear: 'Clear',
      months: {
        january: 'January',
        february: 'February',
        march: 'March',
        april: 'April',
        may: 'May',
        june: 'June',
        july: 'July',
        august: 'August',
        september: 'September',
        october: 'October',
        november: 'November',
        december: 'December',
      },
      shortMonths: {
        jan: 'Jan',
        feb: 'Feb',
        mar: 'Mar',
        apr: 'Apr',
        may: 'May',
        jun: 'Jun',
        jul: 'Jul',
        aug: 'Aug',
        sep: 'Sep',
        oct: 'Oct',
        nov: 'Nov',
        dec: 'Dec',
      },
      weekdays: {
        su: 'Su',
        mo: 'Mo',
        tu: 'Tu',
        we: 'We',
        th: 'Th',
        fr: 'Fr',
        sa: 'Sa',
      },
    },
    combobox: {
      placeholder: 'Select or type...',
      secondaryPlaceholder: 'Add another...',
      selectedListAria: 'Selected items',
      listboxAria: 'Suggestions',
      emptyMessage: 'No matching options',
      removeItemAria: 'Remove {label}',
      enterHint: '↵ Enter',
    },
    stepper: {
      stepsAria: 'Steps',
      completedSuffix: '{label} (completed)',
      currentStepSuffix: '{label} (current step)',
      completedSr: '(completed)',
      percentComplete: '{percent}% Complete',
      stepCounter: 'Step {current} of {total}',
      onboardingStepsAria: 'Onboarding steps',
      onboardingProgressAria:
        'Onboarding progress: Step {current} of {total}',
      onboardingProgressValueText:
        'Step {current} of {total}: {title}',
      onboardingProgressValueTextWithPercent:
        'Step {current} of {total}: {title} ({percent}% complete)',
      onboardingSectionAria: 'Onboarding step {current} of {total}',
      stepFallbackAria: 'Step {step}',
      savedLocal: 'Saved locally',
      saving: 'Saving…',
      networkProblemKeepInput:
        'Network problem. Your input is kept; try again.',
    },
    careerCard: {
      statusClarifying: 'Clarifying',
      statusAwaitingConfirmation: 'Awaiting confirmation',
      statusConfirmed: 'Confirmed',
      statusDiscontinued: 'Discontinued',
      levelJunior: 'Junior level',
      levelMid: 'Mid level',
      levelSenior: 'Senior level',
      recommended: 'Recommended',
      alternative: 'Alternative',
    },
    skillCard: {
      learningStateNotStarted: 'Not started',
      learningStateLearning: 'Learning',
      learningStatePracticing: 'Practicing',
      learningStateProficient: 'Proficient',
      needsClarification: 'Needs clarification',
      aliasPrefix: 'Alias: {alias}',
      removePillAria: 'Remove {name}',
      removeSkillAria: 'Remove skill {name}',
      proficiencyAria: 'Proficiency for {name}',
      selectProficiency: 'Select proficiency',
      proficiencyBeginner: 'Beginner',
      proficiencyIntermediate: 'Intermediate',
      proficiencyAdvanced: 'Advanced',
      proficiencyExpert: 'Expert',
    },
    skillBadge: {
      mastered: 'Proficient',
      in_progress: 'In Progress',
      gap: 'Gap',
      target: 'Target',
      core: 'Core',
      supporting: 'Supporting',
      optional: 'Optional',
      existing: 'Existing',
      transferable: 'Transferable',
      refresh: 'Refresh',
      strengthen: 'Strengthen',
      missing: 'Missing',
      retired: 'Retired',
    },
  },
  ...enDashboardLearning,
  ...enRoadmap,
  ...enQuizProgress,
  ...enMentorUpdatesAi,
  ...enProfileSettings,
  ...enAdmin,
} as const;

type WidenStringLeaves<T> = T extends string
  ? string
  : { [K in keyof T]: WidenStringLeaves<T[K]> };

export type Messages = WidenStringLeaves<typeof en>;
