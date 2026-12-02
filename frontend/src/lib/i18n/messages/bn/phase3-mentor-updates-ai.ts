/**
 * Bangla (`bn`) slice: phase3-mentor-updates-ai
 */

import type { enMentorUpdatesAi } from '../en/phase3-mentor-updates-ai';

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };

export const bnMentorUpdatesAi = {
  mentor: {
    page: {
      unavailableTitle: 'সেবা সাময়িকভাবে অনুপলব্ধ',
      unavailableMessage:
        'এই মুহূর্তে আপনার এআই ক্যারিয়ার মেন্টর লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
      signOut: 'সাইন আউট',
    },
    chat: {
      srTitle: 'এআই ক্যারিয়ার মেন্টর',
      context: {
        focusRoadmap: 'ফোকাস রোডম্যাপ',
        topic: 'টপিক',
        topicChatFallback: 'টপিক চ্যাট',
        topicChatsGroup: 'টপিক চ্যাটসমূহ',
        general: 'সাধারণ',
      },
      disabledBannerTitle: 'এআই মেন্টর বর্তমানে বন্ধ রয়েছে',
      disabledBannerBody:
        'আপনার অ্যাকাউন্টের জন্য নতুন বার্তা পাঠানো এবং নতুন কথোপকথন শুরু করা সাময়িকভাবে বন্ধ রয়েছে। আপনার বিদ্যমান কথোপকথন এবং ৯০ দিনের চ্যাট ইতিহাস আগের মতোই পড়া যাবে।',
      newConversationHeading: 'নতুন কথোপকথন',
      startTopicChat: 'বর্তমান টপিকে চ্যাট শুরু করুন',
      startingTopicChat: 'টপিক চ্যাট শুরু হচ্ছে...',
      focusRoadmapChat: 'ফোকাস রোডম্যাপ চ্যাট',
      generalCareerChat: 'সাধারণ ক্যারিয়ার চ্যাট',
      starting: 'শুরু হচ্ছে...',
      conversationsHeading: 'কথোপকথন',
      loadingConversationsAria: 'কথোপকথন লোড হচ্ছে',
      retry: 'আবার চেষ্টা করুন',
      emptyConversations:
        'এখনো কোনো কথোপকথন নেই। বাংলা, ইংরেজি বা মিশ্র ভাষায় প্রশ্ন করতে উপরে ফোকাস রোডম্যাপ অথবা সাধারণ চ্যাট শুরু করুন।',
      conversationsRegionAria: 'মেন্টর কথোপকথনসমূহ',
      loading: 'লোড হচ্ছে...',
      loadMore: 'আরও লোড করুন',
      openDrawerAria: 'কথোপকথনের ড্রয়ার খুলুন',
      drawerAria: 'কথোপকথন',
      drawerTitle: 'মেন্টর কথোপকথন',
      closeDrawerAria: 'কথোপকথনের ড্রয়ার বন্ধ করুন',
      sidebarAria: 'মেন্টর কথোপকথনের সাইডবার',
      noFocusRoadmapTitle: 'কোনো ফোকাস রোডম্যাপ নির্বাচন করা হয়নি',
      openRoadmaps: 'রোডম্যাপ দেখুন',
      startGeneralChat: 'সাধারণ চ্যাট শুরু করুন',
      threadSectionAria: 'মেন্টর চ্যাট থ্রেড',
      retentionNote: 'বার্তা সর্বোচ্চ ৯০ দিন পর্যন্ত সংরক্ষিত থাকে',
      conversationLogAria: 'মেন্টর কথোপকথন',
      loadOlderMessages: 'পুরনো বার্তা লোড করুন',
      loadingOlderMessages: 'পুরনো বার্তা লোড হচ্ছে...',
      loadingHistoryAria: 'কথোপকথনের ইতিহাস লোড হচ্ছে',
      retryLoadingHistory: 'ইতিহাস পুনরায় লোড করুন',
      emptyThreadTitle: 'আপনার এআই ক্যারিয়ার মেন্টরকে জিজ্ঞাসা করুন',
      emptyThreadBody:
        'আপনার রোডম্যাপ, প্রযুক্তিগত বিষয় বা শেখার পথ সম্পর্কে বাংলা, ইংরেজি বা মিশ্র ভাষায় প্রশ্ন করুন।',
      sessionRefreshedError:
        'বার্তা পাঠানোর সময় আপনার সেশন রিফ্রেশ হয়েছে। বার্তাটি নিরাপদে সম্পন্ন করতে আবার চেষ্টা করুন বোতামে চাপুন।',
      composerLabel: 'এআই ক্যারিয়ার মেন্টরকে বার্তা লিখুন',
      composerPlaceholder:
        'বাংলা, ইংরেজি বা মিশ্র ভাষায় আপনার রোডম্যাপ বা টপিক নিয়ে প্রশ্ন লিখুন...',
      composerDisabledPlaceholder:
        'আপনার অ্যাকাউন্টে এআই মেন্টর বন্ধ থাকায় এটি বর্তমানে শুধুমাত্র পাঠযোগ্য।',
      composerEmptyError: 'পাঠানোর আগে একটি প্রশ্ন লিখুন।',
      composerOverLimitError: 'বার্তা সর্বোচ্চ {max} অক্ষরের মধ্যে হতে হবে।',
      sendMessageAria: 'বার্তা পাঠান',
      send: 'পাঠান',
      loadingContextualAria: 'প্রাসঙ্গিক কথোপকথন লোড হচ্ছে',
      startTopicHeading: 'টপিকভিত্তিক কথোপকথন শুরু করুন',
      startFocusHeading: 'ফোকাস রোডম্যাপ কথোপকথন শুরু করুন',
      startGeneralHeading: 'সাধারণ ক্যারিয়ার কথোপকথন শুরু করুন',
      startDefaultHeading: 'মেন্টর কথোপকথন শুরু করুন',
      startTopicDescMore:
        'বর্তমানে লোড করা কথোপকথনগুলোর মধ্যে এই টপিকের কোনো চ্যাট পাওয়া যায়নি। খুঁজতে আরও কথোপকথন লোড করুন, অথবা নিচে এই টপিকের জন্য নতুন কথোপকথন শুরু করুন।',
      startTopicDescEmpty:
        'এই টপিকের জন্য এখনো কোনো চ্যাট পাওয়া যায়নি। নিচে টপিকভিত্তিক নতুন কথোপকথন শুরু করুন, অথবা কথোপকথন তালিকা থেকে সংরক্ষিত কোনো থ্রেড নির্বাচন করুন।',
      startFocusDescMore:
        'বর্তমানে লোড করা কথোপকথনগুলোর মধ্যে ফোকাস রোডম্যাপের কোনো চ্যাট পাওয়া যায়নি। খুঁজতে আরও কথোপকথন লোড করুন, অথবা নিচে আপনার সক্রিয় রোডম্যাপের ভিত্তিতে নতুন চ্যাট শুরু করুন।',
      startFocusDescEmpty:
        'আপনার ফোকাস রোডম্যাপের জন্য এখনো কোনো চ্যাট পাওয়া যায়নি। নিচে সক্রিয় রোডম্যাপের ভিত্তিতে নতুন চ্যাট শুরু করুন, অথবা অন্য কোনো সংরক্ষিত থ্রেড নির্বাচন করুন।',
      startGeneralDescMore:
        'বর্তমানে লোড করা কথোপকথনগুলোর মধ্যে সাধারণ ক্যারিয়ার চ্যাট পাওয়া যায়নি। খুঁজতে আরও কথোপকথন লোড করুন, অথবা নিচে নতুন একটি শুরু করুন।',
      startGeneralDescEmpty:
        'সাধারণ ক্যারিয়ারের জন্য এখনো কোনো চ্যাট পাওয়া যায়নি। নিচে নতুন একটি শুরু করুন, অথবা কথোপকথন তালিকা থেকে বিদ্যমান কোনো থ্রেড বেছে নিন।',
      startDefaultDesc:
        'আপনার ফোকাস রোডম্যাপ, বর্তমান শেখার টপিক বা সাধারণ প্রযুক্তি ক্যারিয়ার পথের ওপর ভিত্তি করে দিকনির্দেশনা পান।',
      loadMoreConversations: 'আরও কথোপকথন লোড করুন',
      loadingMoreConversations: 'আরও কথোপকথন লোড হচ্ছে...',
      askCurrentTopic: 'বর্তমান টপিক নিয়ে জিজ্ঞাসা করুন',
    },
    message: {
      userMessageAria: 'আপনার বার্তা',
      sending: 'পাঠানো হচ্ছে...',
      deliveryFailedFallback:
        'বার্তাটি পাঠানো যায়নি। আপনার বার্তা সংরক্ষিত আছে।',
      retryIn: '{seconds} সেকেন্ড পর আবার চেষ্টা করুন',
      retry: 'আবার চেষ্টা করুন',
      permanentFailedFallback:
        'বার্তাটি পাঠানো যায়নি। সম্পাদনা করে নতুন বার্তা হিসেবে পাঠান।',
      safetyMessageAria: 'এআই মেন্টর নিরাপত্তা ও সহায়তা বার্তা',
      assistantMessageAria: 'এআই মেন্টরের উত্তর',
      safetyRegionAria: 'সহায়তা ও যত্নের দিকনির্দেশনা',
      safetyHeading: 'সহায়তা ও যত্ন সংক্রান্ত তথ্য (চিকিৎসাবহির্ভূত নির্দেশনা)',
      learningClaimNote:
        'শুধুমাত্র কথোপকথনের প্রসঙ্গ হিসেবে সংরক্ষিত হয়েছে — টপিকের অগ্রগতি যাচাই করতে একটি অনুশীলন কুইজ সম্পন্ন করুন।',
    },
  },
  techUpdates: {
    page: {
      unavailableTitle: 'সেবা সাময়িকভাবে অনুপলব্ধ',
      unavailableMessage:
        'এই মুহূর্তে আপনার দৈনিক প্রযুক্তি আপডেট লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
      signOut: 'সাইন আউট',
    },
    view: {
      breadcrumbAria: 'ব্রেডক্রাম্ব',
      title: 'দৈনিক প্রযুক্তি আপডেট',
      subtitle:
        'আপনার ফোকাস রোডম্যাপের সাথে সামঞ্জস্যপূর্ণ ব্যক্তিগত দৈনিক প্রযুক্তি আপডেট।',
      disabledSectionAria: 'প্রযুক্তি আপডেট বন্ধ থাকার বিজ্ঞপ্তি',
      lockedHeading: 'প্রযুক্তি আপডেট লক করা আছে',
      lockedMeta: 'প্রিমিয়াম ফিচার · আপনার প্ল্যানে বন্ধ রয়েছে',
      lockedBody:
        'আপনার ফোকাস রোডম্যাপ, কাঙ্ক্ষিত পেশা এবং দক্ষতার সাথে সামঞ্জস্যপূর্ণ প্রতিদিন একটি যাচাইকৃত ও উৎস-ভিত্তিক প্রযুক্তি আপডেট পান।',
      subscribeButton: 'সাবস্ক্রাইব করুন',
      subscribeNotice:
        'সাবস্ক্রিপশন চেকআউট শীঘ্রই আসছে। আপনার অ্যাকাউন্টে প্রাথমিক প্রবেশাধিকার চালু করতে অ্যাডমিনিস্ট্রেটরের সাথে যোগাযোগ করুন।',
      loadingSectionAria: 'প্রযুক্তি আপডেট লোড হচ্ছে',
      loadingText: 'আপনার ব্যক্তিগত প্রযুক্তি আপডেট লোড হচ্ছে...',
      errorSectionAria: 'প্রযুক্তি আপডেট লোডে ত্রুটি',
      signIn: 'সাইন ইন',
      tryAgain: 'আবার চেষ্টা করুন',
      noImportantChangesFallback:
        'আজ আপনার বর্তমান শেখার পথের জন্য গুরুত্বপূর্ণ কোনো পরিবর্তন নেই।',
      temporarilyUnavailableFallback:
        'প্রযুক্তি আপডেট সাময়িকভাবে অনুপলব্ধ।',
      pendingAria: 'আজকের আপডেট তৈরির অপেক্ষায়',
      pendingTitle:
        'আজকের প্রযুক্তি আপডেট ব্যাকগ্রাউন্ডে তৈরির জন্য নির্ধারিত রয়েছে',
      pendingBody:
        'যাচাইকৃত বাহ্যিক রিলিজ নোট ও ডকুমেন্টেশন থেকে আপনার টাইমজোন অনুযায়ী ঘণ্টাভিত্তিক সময়সূচিতে দৈনিক আপডেট তৈরি করা হয়। পূর্বে সরবরাহকৃত আপডেটগুলো নিচে দেখতে পারবেন।',
      noChangesAria: 'আজ গুরুত্বপূর্ণ কোনো পরিবর্তন নেই',
      noChangesBody:
        'আমরা আপনার ফোকাস রোডম্যাপ ও দক্ষতার বিপরীতে আজকের প্রযুক্তি রিলিজগুলো যাচাই করেছি এবং অপ্রয়োজনীয় তথ্য বাদ দিয়েছি।',
      unavailableAria: 'প্রযুক্তি আপডেট সাময়িকভাবে অনুপলব্ধ',
      unavailableBody:
        'আজকের জন্য নতুন বাহ্যিক উৎস যাচাই সম্পন্ন করা যায়নি। আমরা কখনোই পুরনো মডেল স্মৃতি থেকে কাল্পনিক দৈনিক আপডেট তৈরি করি না।',
      filterGroupAria: 'প্রযুক্তি আপডেট ফিল্টার করুন',
      filterAll: 'সবগুলো',
      filterHighRelevance: 'উচ্চ প্রাসঙ্গিকতা',
      filterUnread: 'অপঠিত',
      emptyAllAria: 'এখনো কোনো প্রযুক্তি আপডেট সরবরাহ করা হয়নি',
      emptyAllTitle: 'এখনো কোনো প্রযুক্তি আপডেট নেই',
      emptyAllBody:
        'আপনার ফোকাস রোডম্যাপ এবং শেখার পর্যায়ের সাথে সামঞ্জস্যপূর্ণ কোনো গুরুত্বপূর্ণ প্রযুক্তি রিলিজ এলে তা স্বয়ংক্রিয়ভাবে এখানে দেখা যাবে।',
      emptyFilteredAria: 'বর্তমান ফিল্টারের সাথে কোনো প্রযুক্তি আপডেট মেলেনি',
      emptyFilteredTitle: 'এই ফিল্টারের সাথে কোনো আপডেট মেলেনি',
      emptyFilteredBody:
        'সরবরাহকৃত সব প্রযুক্তি আপডেট দেখতে সক্রিয় ফিল্টারটি মুছে দিন।',
      clearFilters: 'ফিল্টার মুছুন',
      deliveredListAria: 'সরবরাহকৃত প্রযুক্তি আপডেটসমূহ',
      loadMore: 'আরও লোড করুন',
      closeDetailsAria: 'আপডেটের বিস্তারিত বন্ধ করুন',
      refreshingDetails: 'আপডেটের বিস্তারিত রিফ্রেশ হচ্ছে...',
      openSourceReference: 'মূল উৎস দেখুন',
      close: 'বন্ধ করুন',
    },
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
      awareness_only: 'শুধুমাত্র অবগতির জন্য',
    },
    card: {
      todaysUpdate: 'আজকের আপডেট',
      read: 'পঠিত',
      unread: 'অপঠিত',
      whatChanged: 'কী পরিবর্তিত হয়েছে',
      whyItMatters: 'এটি আপনার জন্য কেন গুরুত্বপূর্ণ',
      roadmapRelevancePrefix: 'রোডম্যাপের সাথে সম্পর্ক:',
      source: 'উৎস: {publisher}',
      fetched: 'সংগৃহীত {date}',
      officialReference: 'অফিশিয়াল রেফারেন্স',
      viewDetails: 'বিস্তারিত দেখুন',
      markAsRead: 'পঠিত হিসেবে চিহ্নিত করুন',
    },
  },
  ai: {
    loading: {
      fallbackError:
        'এই মুহূর্তে এটি তৈরি করা সম্ভব হয়নি। আপনার তথ্য সংরক্ষিত আছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      statusQueued: 'প্রসেসিংয়ের জন্য সারিবদ্ধ রয়েছে...',
      statusPreparing: 'আপনার ব্যক্তিগত কনটেন্ট তৈরি করা হচ্ছে...',
      statusSucceeded: 'প্রস্তুত।',
      chipQueued: 'অপেক্ষমাণ',
      chipPreparing: 'প্রস্তুত হচ্ছে',
      chipSucceeded: 'সম্পন্ন',
      chipFailed: 'পুনরায় চেষ্টা প্রয়োজন',
      dataSavedReassurance: 'আপনার তথ্য সংরক্ষিত আছে।',
      retry: 'আবার চেষ্টা করুন',
      signIn: 'সাইন ইন',
    },
    recommendation: {
      defaultSourceLabel: 'এআই সুপারিশ',
      defaultDisclaimer:
        'শুধুমাত্র এআই শেখার দিকনির্দেশনা — এটি চাকরির কোনো নিশ্চয়তা দেয় না এবং লক করা রোডম্যাপ নীরবে পরিবর্তন করে না।',
      dismissedLabel: 'এআই পরামর্শ সরিয়ে দেওয়া হয়েছে',
      restore: 'পুনরুদ্ধার করুন',
      dismiss: 'বাদ দিন',
    },
    feedback: {
      rateQualityLabel: 'মান মূল্যায়ন করুন:',
      rateAriaLabel: 'এই কনটেন্টটি রেটিং দিন',
      reportedBadge: 'রিপোর্ট করা হয়েছে',
      reportIssueButton: 'সমস্যা রিপোর্ট করুন',
      yourReviewHeading: 'আপনার পর্যালোচনা',
      editButton: 'সম্পাদনা',
      yourReportHeading: 'আপনার রিপোর্ট',
      ratingCommentLabel: 'রেটিং মন্তব্য (ঐচ্ছিক)',
      ratingCommentPlaceholder:
        'উপযোগিতা বা স্পষ্টতা নিয়ে ঐচ্ছিক মতামত লিখুন...',
      commentOverLimit: 'মন্তব্য সর্বোচ্চ {max} অক্ষরের মধ্যে হতে হবে।',
      saving: 'সংরক্ষণ হচ্ছে...',
      updateRating: 'রেটিং হালনাগাদ করুন',
      submitRating: 'রেটিং জমা দিন',
      cancel: 'বাতিল করুন',
      reportModalTitle: 'কনটেন্টের সমস্যা রিপোর্ট করুন',
      reportModalDescription:
        'এই কনটেন্টটি রিপোর্ট করার মূল কারণ নির্বাচন করুন। স্বতন্ত্র শিক্ষার্থীদের রিপোর্টগুলো পর্যালোচনা বা পুনর্গঠনের প্রয়োজনীয় কনটেন্ট চিহ্নিত করতে সাহায্য করে।',
      reasonLegend: 'রিপোর্টের কারণ',
      reasonGroupAria: 'রিপোর্টের কারণ',
      reasons: {
        incorrect: {
          label: 'ভুল তথ্য',
          hint: 'প্রযুক্তিগত ভুল, সঠিক উত্তরের ত্রুটি বা অকার্যকর দিকনির্দেশনা।',
        },
        unclear: {
          label: 'অস্পষ্ট বা বিভ্রান্তিকর',
          hint: 'দ্ব্যর্থক ভাষা, প্রসঙ্গের ঘাটতি বা অনুসরণ করতে কঠিন গঠন।',
        },
        unfair_scoring: {
          label: 'অন্যায্য এআই মূল্যায়ন',
          hint: 'রুব্রিক মূল্যায়নে সঠিক বাংলা, ইংরেজি বা মিশ্র ভাষার যুক্তি বিবেচিত হয়নি।',
        },
        outdated: {
          label: 'পুরনো কনটেন্ট',
          hint: 'অপ্রচলিত এপিআই, পুরনো সংস্করণ বা হালনাগাদ নয় এমন ইকোসিস্টেম নির্দেশনা।',
        },
        inappropriate: {
          label: 'অনুপযুক্ত কনটেন্ট',
          hint: 'অনিরাপদ, অপ্রাসঙ্গিক বা নীতিমালা লঙ্ঘনকারী বিষয়বস্তু।',
        },
        other: {
          label: 'অন্যান্য সমস্যা',
          hint: 'মান বা ফরম্যাটিং সংক্রান্ত অন্য যেকোনো সমস্যা।',
        },
      },
      additionalDetailsLabel: 'অতিরিক্ত বিবরণ (ঐচ্ছিক)',
      additionalDetailsPlaceholder:
        'কী ভুল, অস্পষ্ট বা অন্যায্যভাবে মূল্যায়িত হয়েছে তা সংক্ষেপে লিখুন...',
      submitting: 'জমা দেওয়া হচ্ছে...',
      submitReport: 'রিপোর্ট জমা দিন',
      toastRatingSavedTitle: 'রেটিং সংরক্ষিত হয়েছে',
      toastRatingSavedMessage: 'আপনার রেটিং ({score}/৫) সংরক্ষিত হয়েছে।',
      toastReportSubmittedTitle: 'রিপোর্ট জমা দেওয়া হয়েছে',
      toastReportSubmittedMessage:
        'ধন্যবাদ। পর্যালোচনার জন্য আপনার রিপোর্ট গৃহীত হয়েছে।',
      toastAlreadyReportedTitle: 'ইতিমধ্যে রিপোর্ট করা হয়েছে',
      toastAlreadyReportedMessage:
        'আপনি ইতিমধ্যে এই আইটেমটির জন্য একটি রিপোর্ট জমা দিয়েছেন।',
    },
    starRating: {
      defaultAriaLabel: 'এই কনটেন্টটি রেটিং দিন',
      starSingular: '{count} তারা',
      starPlural: '{count} তারা',
    },
  },
} as const satisfies Widen<typeof enMentorUpdatesAi>;
