/**
 * Bangla (`bn`) slice: phase3-roadmap
 */

import type { enRoadmap } from '../en/phase3-roadmap';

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
      emptyConfirmedTitle: 'আপনার রোডম্যাপ তৈরির জন্য প্রস্তুত',
      emptyConfirmedSingleDescription:
        'আপনার ক্যারিয়ার লক্ষ্য নিশ্চিত হয়েছে। এখনই আপনার ব্যক্তিগতকৃত খসড়া রোডম্যাপ তৈরি করুন।',
      emptyConfirmedMultiDescription:
        'ব্যক্তিগতকৃত খসড়া রোডম্যাপ তৈরি করতে নিচের নিশ্চিতকৃত ক্যারিয়ার লক্ষ্যগুলোর মধ্য থেকে একটি নির্বাচন করুন।',
      selectGoalGroupAria:
        'রোডম্যাপ তৈরির জন্য প্রস্তুত নিশ্চিতকৃত ক্যারিয়ার লক্ষ্যসমূহ',
      selectGoalPrompt:
        'রোডম্যাপ তৈরি শুরু করার আগে উপরে একটি নিশ্চিতকৃত ক্যারিয়ার লক্ষ্য নির্বাচন করুন।',
      loadingGoalsSr: 'আপনার নিশ্চিতকৃত ক্যারিয়ার লক্ষ্যগুলো যাচাই করা হচ্ছে...',
      goalsLoadErrorTitle: 'নিশ্চিতকৃত ক্যারিয়ার লক্ষ্য লোড করা যায়নি',
      goalLevelBadge: 'লক্ষ্য স্তর: {level}',
      startOnboardingCta: 'ক্যারিয়ার লক্ষ্য নির্ধারণ করুন',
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
      primaryOnboardingCta: 'এখনই আমার রোডম্যাপ তৈরি করুন',
      startingLoading: 'তৈরি শুরু হচ্ছে...',
      loadingTitle: 'আপনার রোডম্যাপ খসড়া তৈরি হচ্ছে',
      pausedTitle: 'রোডম্যাপ তৈরি সাময়িকভাবে স্থগিত',
      pausedMessage:
        'নতুন রোডম্যাপ তৈরি বর্তমানে বন্ধ আছে। আপনার বিদ্যমান রোডম্যাপ, সংস্করণ এবং শেখার অগ্রগতি সচল রয়েছে।',
      missingIdError:
        'আপনার রোডম্যাপ তৈরি হয়েছে, তবে এর শনাক্তকারী পাওয়া যায়নি। দেখতে রোডম্যাপ তালিকায় যান।',
      invalidResultError:
        'তৈরিকৃত রোডম্যাপের ফলাফল যাচাই করা যায়নি। অবস্থা দেখতে রোডম্যাপ তালিকায় যান অথবা আবার চেষ্টা করুন।',
      jobUnavailableError:
        'এই রোডম্যাপ তৈরির কাজটি আর পাওয়া যাচ্ছে না অথবা যাচাই করা যাচ্ছে না। আপনার নিশ্চিতকৃত ক্যারিয়ার লক্ষ্য সংরক্ষিত রয়েছে।',
      completeProfileLink: 'প্রোফাইল সম্পূর্ণ করুন',
      missingProfileFieldsPrefix: 'অসম্পূর্ণ প্রোফাইল তথ্য: {fields}।',
      manageRoadmapsLink: 'রোডম্যাপ পরিচালনা করুন',
      manageGoalsLink: 'লক্ষ্য পরিচালনা করুন',
      reviewGoalLink: 'লক্ষ্য পর্যালোচনা ও নিশ্চিত করুন',
      openExistingRoadmapLink: 'বিদ্যমান রোডম্যাপ খুলুন',
      startFreshAttempt: 'নতুন করে শুরু করুন',
      missingFieldLabels: {
        current_role: 'বর্তমান পেশা',
        experience_level: 'অভিজ্ঞতার স্তর',
        existing_skills: 'দক্ষতাসমূহ',
        learning_preference: 'শেখার ধরন',
        preferred_daily_hours: 'দৈনিক পড়াশোনার সময়',
        timezone: 'টাইমজোন',
        active_career_goal: 'নিশ্চিতকৃত ক্যারিয়ার লক্ষ্য',
      },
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
