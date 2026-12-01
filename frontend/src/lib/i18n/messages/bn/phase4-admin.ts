/**
 * Bangla (`bn`) slice: phase4-admin
 */

import type { enAdmin } from '../en/phase4-admin';

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };

export const bnAdmin = {
  admin: {
    common: {
      retry: 'আবার চেষ্টা করুন',
      cancel: 'বাতিল করুন',
      on: 'চালু',
      off: 'বন্ধ',
      enabled: 'চালু',
      disabled: 'বন্ধ',
      inherit: 'ডিফল্ট',
    },
    status: {
      active: 'সক্রিয়',
      suspended: 'স্থগিত',
    },
    layout: {
      unavailableTitle: 'অ্যাডমিন কনসোল সাময়িকভাবে অনুপলব্ধ',
      unavailableBody:
        'এই মুহূর্তে অ্যাডমিনিস্ট্রেটর অধিকার যাচাই করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      tryAgain: 'আবার চেষ্টা করুন',
      signOut: 'সাইন আউট',
      accessDeniedCode: '৪০৩ প্রবেশাধিকার অনুমোদিত নয়',
      accessDeniedTitle: 'অ্যাডমিনিস্ট্রেটর প্রবেশাধিকার প্রয়োজন',
      suspendedDeniedBody:
        'স্থগিত অ্যাকাউন্ট থেকে অ্যাডমিন কনসোলে প্রবেশ করা যায় না। আপনি এখনও অ্যাকাউন্ট সেটিংস পরিচালনা করতে বা অ্যাকাউন্ট মুছে ফেলার অনুরোধ করতে পারবেন।',
      nonAdminDeniedBody:
        'আপনার অ্যাকাউন্টে সক্রিয় প্ল্যাটফর্ম অ্যাডমিনিস্ট্রেটর অধিকার নেই। এই অংশটি কেবল সার্ভার-যাচাইকৃত অ্যাডমিনিস্ট্রেটরদের জন্য সংরক্ষিত।',
      goToAccountSettings: 'অ্যাকাউন্ট সেটিংসে যান',
      backToDashboard: 'ড্যাশবোর্ডে ফিরে যান',
    },
    featureLabels: {
      roadmap_generator: {
        label: 'রোডম্যাপ জেনারেটর',
        description:
          'ব্যক্তিগত ক্যারিয়ার রোডম্যাপ তৈরি, সংশোধন এবং একীভূত করার প্রস্তাবনা প্রস্তুত করে।',
      },
      daily_plan: {
        label: 'দৈনিক পরিকল্পনা',
        description:
          'ধারাবাহিক দৈনিক পরিকল্পনা তৈরি, পুনর্গঠন এবং প্রস্তুত করে।',
      },
      quiz_practice: {
        label: 'কুইজ অনুশীলন',
        description:
          'বিষয়ভিত্তিক কুইজ (বহুনির্বাচনী ও সংক্ষিপ্ত লিখিত উত্তর) তৈরি ও জমা নেয়।',
      },
      ai_practice_review: {
        label: 'এআই অনুশীলন পর্যালোচনা',
        description:
          'জমাকৃত সংক্ষিপ্ত লিখিত উত্তরের জন্য স্বয়ংক্রিয় রুব্রিক-ভিত্তিক মূল্যায়ন প্রদান করে।',
      },
      progress_tracking: {
        label: 'অগ্রগতি ট্র্যাকিং',
        description:
          'শেখার প্রমাণ এবং ক্যারিয়ার-স্তর অনুযায়ী দক্ষতার ধাপ পরিবর্তন সংরক্ষণ করে।',
      },
      ai_mentor: {
        label: 'এআই মেন্টর',
        description: 'প্রাসঙ্গিক ক্যারিয়ার পরামর্শের চ্যাট সেশন পরিচালনা করে।',
      },
      technology_update: {
        label: 'দৈনিক প্রযুক্তি আপডেট',
        description:
          'ব্যক্তিগতকৃত দৈনিক প্রযুক্তি তথ্য (চালু না করা পর্যন্ত প্রতি ব্যবহারকারীর জন্য স্বয়ংক্রিয়ভাবে বন্ধ থাকে)।',
      },
    },
    table: {
      emptyTitle: 'কোনো মিলে যাওয়া তথ্য পাওয়া যায়নি',
      emptyDescription:
        'ফলাফল দেখতে আপনার ফিল্টার বা তারিখের পরিসীমা পরিবর্তন করুন।',
      clearFilters: 'ফিল্টার মুছুন',
      refreshing: 'ফলাফল হালনাগাদ হচ্ছে…',
      previous: 'পূর্ববর্তী',
      next: 'পরবর্তী',
      pageLabel: 'পৃষ্ঠা {page}',
    },
    usage: {
      title: 'অ্যাডমিন ড্যাশবোর্ড',
      subtitle:
        'প্ল্যাটফর্মের ব্যবহার এবং এআই ব্যয়ের পরিসংখ্যান পর্যবেক্ষণ করুন। শিক্ষার্থীদের ব্যক্তিগত কনটেন্ট এতে অন্তর্ভুক্ত নয়।',
      retentionNotice: {
        lead: 'তথ্য সংরক্ষণের সময়সীমা:',
        beforeDays: 'এআই পরিচালনা লগ সর্বোচ্চ',
        days: '৩০ দিন',
        afterDays:
          'পর্যন্ত সংরক্ষণ করা হয়। সক্রিয় সংরক্ষণ সময়সীমার চেয়ে পুরোনো অনুরোধগুলো মুছে ফেলা হয় এবং সেগুলো ঐতিহাসিক এআই মোট হিসাব বা সিরিজ তালিকায় দেখা যায় না।',
      },
      aggregateHeading: 'সামগ্রিক ব্যবহার',
      inclusiveRange: 'অন্তর্ভুক্ত UTC পরিসীমা: {from} থেকে {to}',
      filters: {
        range: 'পরিসীমা',
        fromUtc: 'শুরু (UTC)',
        toUtc: 'শেষ (UTC)',
        groupBy: 'বিভাজন',
        applyRange: 'পরিসীমা প্রয়োগ করুন',
      },
      presets: {
        last7Days: 'গত ৭ দিন',
        last14Days: 'গত ১৪ দিন',
        last30Days: 'গত ৩০ দিন',
        thisMonth: 'চলতি মাস',
        last90Days: 'গত ৯০ দিন',
        custom: 'নির্ধারিত',
      },
      groupByOptions: {
        day: 'দিন (UTC)',
        feature: 'ফিচার',
        provider: 'প্রোভাইডার',
      },
      validation: {
        invalidStartDate: 'একটি বৈধ UTC শুরুর তারিখ লিখুন (YYYY-MM-DD)।',
        invalidEndDate: 'একটি বৈধ UTC শেষ তারিখ লিখুন (YYYY-MM-DD)।',
        startAfterEnd:
          'শুরুর তারিখ অবশ্যই শেষ তারিখের সমান বা তার আগে হতে হবে।',
        rangeTooLong:
          'তারিখের পরিসীমা সর্বোচ্চ {maxDays} অন্তর্ভুক্ত UTC দিনের বেশি হতে পারবে না।',
      },
      retryUsage: 'ব্যবহারের তথ্য পুনরায় লোড করুন',
      metrics: {
        inSelectedRange: 'নির্বাচিত UTC পরিসীমায়',
        totalUsers: {
          label: 'মোট ব্যবহারকারী',
          helper: 'গত ৭ দিনে সক্রিয় {count} জন',
        },
        roadmapsLocked: {
          label: 'লক করা রোডম্যাপ',
        },
        quizzesSubmitted: {
          label: 'জমাকৃত কুইজ',
        },
        mentorMessages: {
          label: 'মেন্টর বার্তা (সংখ্যা)',
          helper: 'শুধুমাত্র সামগ্রিক সংখ্যা — বার্তার বিষয়বস্তু নয়',
        },
        techUpdatesGenerated: {
          label: 'তৈরিকৃত প্রযুক্তি আপডেট',
        },
        aiRequests: {
          label: 'এআই অনুরোধ',
          helper: '{failures} ব্যর্থতা · {fallbacks} ফলব্যাক',
        },
        aiUsageUnits: {
          label: 'এআই ব্যবহারের ইউনিট',
          helper: '{input} ইনপুট · {output} আউটপুট',
        },
        estimatedAiCost: {
          label: 'আনুমানিক এআই ব্যয়',
          helper: '৩০ দিনের সংরক্ষিত লগ সময়সীমার মধ্যে',
        },
      },
      series: {
        heading: 'এআই অনুরোধের ধারা ({groupBy})',
        groupByLabels: {
          day: 'দিন',
          feature: 'ফিচার',
          provider: 'প্রোভাইডার',
        },
        bucketSingular: '{count}টি ভাগ',
        bucketPlural: '{count}টি ভাগ',
        bucketMeta: '{requests} অনুরোধ · {cost}',
      },
      table: {
        regionLabel: 'এআই ব্যবহারের ধারা বিশ্লেষণ সারণি',
        colFeature: 'ফিচার',
        colProvider: 'প্রোভাইডার',
        colUtcDate: 'UTC তারিখ',
        colRequests: 'অনুরোধ',
        colFailures: 'ব্যর্থতা',
        colFallbacks: 'ফলব্যাক',
        colInputUnits: 'ইনপুট ইউনিট',
        colOutputUnits: 'আউটপুট ইউনিট',
        colEstCostUsd: 'আনুমানিক ব্যয় (USD)',
        emptyTitle: 'এই পরিসীমায় ব্যবহারের কোনো তথ্য নেই',
        emptyDescription:
          'নির্বাচিত পরিসীমা বা বিভাজনের জন্য শূন্য ব্যবহার স্বাভাবিক।',
      },
    },
    users: {
      title: 'প্ল্যাটফর্ম ব্যবহারকারী',
      subtitle:
        'ব্যবহারকারীর অ্যাকাউন্ট খুঁজুন, সামগ্রিক কার্যক্রম ও কার্যকর ফিচার প্রবেশাধিকার দেখুন, অথবা বাধ্যতামূলক অডিট কারণ উল্লেখ করে অ্যাকাউন্ট স্থগিত বা পুনরায় সক্রিয় করুন।',
      toast: {
        suspended: '{contact} অ্যাকাউন্টটি স্থগিত করা হয়েছে।',
        reactivated: '{contact} অ্যাকাউন্টটি পুনরায় সক্রিয় করা হয়েছে।',
      },
      filters: {
        searchLabel: 'ইমেইল, ফোন বা ব্যবহারকারীর UUID দিয়ে খুঁজুন',
        searchPlaceholder: 'যোগাযোগের অংশ বা UUID লিখুন…',
        statusLabel: 'অ্যাকাউন্টের অবস্থা',
        statusAll: 'সকল অবস্থা',
        searchButton: 'খুঁজুন',
      },
      table: {
        regionLabel: 'অ্যাডমিন ব্যবহারকারী তালিকা সারণি',
        colContact: 'যোগাযোগ',
        colStatus: 'অবস্থা',
        colRoadmaps: 'রোডম্যাপ',
        colTechUpdates: 'প্রযুক্তি আপডেট',
        colCreatedUtc: 'তৈরির সময় (UTC)',
        colLastActiveUtc: 'সর্বশেষ সক্রিয় (UTC)',
        colActions: 'পদক্ষেপ',
        inspectAria: '{contact} পর্যালোচনা করুন',
        inspectTitle: 'ব্যবহারকারী পর্যালোচনা করুন',
        emptyTitle: 'আপনার ফিল্টারের সাথে কোনো ব্যবহারকারী মেলেনি',
        emptyDescription:
          'অন্য কোনো অনুসন্ধান শব্দ চেষ্টা করুন অথবা সক্রিয় ফিল্টার মুছে ফেলুন।',
      },
    },
    userDrawer: {
      title: 'ব্যবহারকারীর অ্যাকাউন্ট বিবরণ',
      closeAria: 'ব্যবহারকারীর বিবরণ প্যানেল বন্ধ করুন',
      fields: {
        email: 'ইমেইল',
        phone: 'ফোন',
        created: 'তৈরির সময়',
        lastActive: 'সর্বশেষ সক্রিয়',
      },
      counts: {
        heading: 'সামগ্রিক কার্যক্রমের সংখ্যা',
        privacyNote: 'শুধুমাত্র সংখ্যা — ব্যক্তিগত কনটেন্ট অন্তর্ভুক্ত নয়',
        roadmaps: 'রোডম্যাপ',
        quizzesSubmitted: 'জমাকৃত কুইজ',
        mentorMessages: 'মেন্টর বার্তা (সংখ্যা)',
        aiRequests: 'এআই অনুরোধ',
      },
      features: {
        heading: 'কার্যকর ফিচার প্রবেশাধিকার',
        regionLabel: 'ব্যবহারকারীর কার্যকর ফিচার প্রবেশাধিকার সারণি',
        colFeature: 'ফিচার',
        colGlobal: 'গ্লোবাল',
        colUserOverride: 'ব্যবহারকারীর ওভাররাইড',
        colEffective: 'কার্যকর',
      },
      manageOverridesLink: 'ফিচার ওভাররাইড পরিচালনা করুন',
      suspendUser: 'ব্যবহারকারী স্থগিত করুন',
      reactivateUser: 'ব্যবহারকারী সক্রিয় করুন',
    },
    statusModal: {
      suspendTitle: 'ব্যবহারকারীর অ্যাকাউন্ট স্থগিত করুন',
      reactivateTitle: 'ব্যবহারকারীর অ্যাকাউন্ট পুনরায় সক্রিয় করুন',
      targetAccount: 'নির্বাচিত অ্যাকাউন্ট: {contact} ({shortId}…)',
      suspendWarning:
        'অ্যাকাউন্ট স্থগিত করলে ফিচার ওভাররাইড নির্বিশেষে সকল সাধারণ শিক্ষণ ও এআই ফিচার বন্ধ হয়ে যায়। শিক্ষার্থীর বিদ্যমান তথ্য সুরক্ষিত থাকে এবং ব্যবহারকারী অ্যাকাউন্ট মুছে ফেলার সুযোগ পান।',
      reactivateInfo:
        'পুনরায় সক্রিয় করলে বর্তমান গ্লোবাল ও ব্যবহারকারী-ভিত্তিক ফিচার নিয়ন্ত্রণ সাপেক্ষে সংরক্ষিত সকল রোডম্যাপ, দৈনিক পরিকল্পনা এবং শেখার অগ্রগতিতে প্রবেশাধিকার ফিরে আসে।',
      reasonLabel: 'বাধ্যতামূলক অডিট কারণ',
      characterCount: '{current} / {max} অক্ষর',
      suspendPlaceholder:
        'এই অ্যাকাউন্ট স্থগিত করার নীতিগত কারণ লিখুন (৩–৩০০ অক্ষর)…',
      reactivatePlaceholder:
        'এই অ্যাকাউন্ট পুনরায় সক্রিয় করার কারণ লিখুন (৩–৩০০ অক্ষর)…',
      reasonHint:
        'অপরিবর্তনীয় অ্যাডমিন অডিট লগে সংরক্ষিত হবে (৩–৩০০ অক্ষর বাধ্যতামূলক)।',
      confirmSuspend: 'স্থগিত নিশ্চিত করুন',
      confirmReactivate: 'সক্রিয় নিশ্চিত করুন',
      validation: {
        controlChars: 'কারণে অসমর্থিত কন্ট্রোল অক্ষর রয়েছে।',
        lengthRange: 'কারণটি {min} থেকে {max} অক্ষরের মধ্যে হতে হবে।',
      },
    },
    features: {
      title: 'ফিচার প্রবেশাধিকার নিয়ন্ত্রণ',
      subtitle:
        'গ্লোবাল ফিচার প্রাপ্যতা এবং ব্যবহারকারী-ভিত্তিক ফিচার ওভাররাইড পরিচালনা করুন। প্রতিটি পরিবর্তন সার্ভারে যাচাই করা হয় এবং অপরিবর্তনীয় অডিট লগে সংরক্ষিত থাকে।',
      globalOn: 'গ্লোবাল চালু',
      globalOff: 'গ্লোবাল বন্ধ',
      toastGlobalEnabled: '{feature} এখন গ্লোবালি চালু করা হয়েছে।',
      toastGlobalDisabled: '{feature} এখন গ্লোবালি বন্ধ করা হয়েছে।',
      formula: {
        expression:
          'অ্যাকাউন্ট সক্রিয় ∧ গ্লোবাল চালু ∧ (ব্যবহারকারীর ওভাররাইড ?? ডিফল্ট) = কার্যকর প্রবেশাধিকার',
        beforeOff: 'প্রতি ব্যবহারকারীর জন্য স্বয়ংক্রিয়ভাবে',
        afterOff:
          'থাকে যতক্ষণ না তা চালু করা হয়। কোনো ফিচার বন্ধ করলে কেবল নতুন কনটেন্ট তৈরি বন্ধ হয় এবং শিক্ষার্থীর বিদ্যমান রোডম্যাপ, পরিকল্পনা বা অগ্রগতি কখনোই মুছে ফেলা হয় না।',
      },
      globalMatrix: {
        heading: 'গ্লোবাল ফিচার তালিকা',
        subtitle:
          'গ্লোবাল সুইচ তাৎক্ষণিকভাবে সকল ব্যবহারকারীর জন্য প্রযোজ্য হয়। গ্লোবালি বন্ধ কোনো ফিচার ব্যবহারকারী-ভিত্তিক চালু সেটিংস দিয়ে ওভাররাইড করা যায় না।',
        retryFeatures: 'ফিচার তালিকা পুনরায় লোড করুন',
        updatedAt: 'হালনাগাদ: {timestamp}',
      },
      overrides: {
        heading: 'ব্যবহারকারী-ভিত্তিক ফিচার ওভাররাইড',
        subtitle:
          'একজন ব্যবহারকারীর অ্যাকাউন্ট খুঁজে বের করে পৃথক ফিচারের প্রবেশাধিকার চালু, বন্ধ বা ডিফল্ট হিসেবে নির্ধারণ করুন (প্রতি ব্যবহারকারীর জন্য দৈনিক প্রযুক্তি আপডেট চালু করাসহ)।',
        searchLabel: 'ব্যবহারকারী খুঁজুন (ইমেইল, ফোনের অংশ বা UUID)',
        searchPlaceholder: 'ইমেইল, ফোনের অংশ বা UUID লিখুন…',
        searchingAria: 'ব্যবহারকারী খোঁজা হচ্ছে',
        clearSearchAria: 'ব্যবহারকারী অনুসন্ধান মুছুন',
        noUsersFound:
          'মিলে যাওয়া কোনো ব্যবহারকারী পাওয়া যায়নি। অন্য কোনো যোগাযোগের অংশ বা UUID চেষ্টা করুন।',
        matchingUsersAria: 'মিলে যাওয়া ব্যবহারকারীগণ',
        selectedBadge: 'নির্বাচিত',
        selectPrompt:
          'ব্যবহারকারী-ভিত্তিক ফিচার ওভাররাইড দেখতে ও পরিচালনা করতে উপরে একজন ব্যবহারকারী খুঁজুন এবং নির্বাচন করুন।',
        retryUser: 'ব্যবহারকারীর তথ্য পুনরায় লোড করুন',
        changeUser: 'ব্যবহারকারী পরিবর্তন করুন',
        suspendedBefore: 'এই অ্যাকাউন্টটি',
        suspendedEmphasis: 'স্থগিত অবস্থায় আছে',
        suspendedAfter:
          '। সিস্টেম স্থগিতাদেশ সকল ফিচারের অনুমতিকে অকার্যকর করে — অ্যাকাউন্ট পুনরায় সক্রিয় না হওয়া পর্যন্ত কার্যকর প্রবেশাধিকার বন্ধ থাকবে।',
        tableRegionLabel: 'ব্যবহারকারী-ভিত্তিক ফিচার ওভাররাইড সারণি',
        colFeature: 'ফিচার',
        colGlobal: 'গ্লোবাল',
        colUserOverride: 'ব্যবহারকারীর ওভাররাইড',
        colEffectiveAccess: 'কার্যকর প্রবেশাধিকার',
        defaultOff: 'ডিফল্ট বন্ধ',
        defaultOn: 'ডিফল্ট চালু',
        overrideGroupAria: '{feature} ওভাররাইড',
        effectiveOn: 'কার্যকর চালু',
        effectiveOff: 'কার্যকর বন্ধ',
        stateInheritDefault: 'ডিফল্ট অনুসরণ',
        toastUpdated: '{feature}-এর ওভাররাইড {state} হিসেবে হালনাগাদ করা হয়েছে।',
      },
    },
    auditLogs: {
      title: 'অ্যাডমিন অডিট লগ',
      subtitle:
        'প্রতিটি প্রশাসনিক অবস্থা পরিবর্তন এবং ফিচার-নিয়ন্ত্রণ কার্যক্রমের অপরিবর্তনীয় ও সংযোজনযোগ্য নথি।',
      filters: {
        actionLabel: 'কার্যক্রম',
        actionPlaceholder: 'যেমন user.suspend',
        actorLabel: 'সম্পাদনকারীর UUID',
        actorPlaceholder: 'অ্যাডমিন UUID',
        targetLabel: 'নির্দিষ্ট ব্যবহারকারীর UUID',
        targetPlaceholder: 'নির্দিষ্ট ব্যবহারকারীর UUID',
        fromLabel: 'অডিট শুরু (UTC)',
        fromPlaceholder: 'শুরুর তারিখ',
        toLabel: 'অডিট শেষ (UTC)',
        toPlaceholder: 'শেষ তারিখ',
        filterButton: 'ফিল্টার করুন',
      },
      validation: {
        invalidActorUuid: 'সম্পাদনকারীর আইডি অবশ্যই একটি বৈধ UUID হতে হবে।',
        invalidTargetUuid:
          'নির্দিষ্ট ব্যবহারকারীর আইডি অবশ্যই একটি বৈধ UUID হতে হবে।',
        startAfterEnd:
          'অডিট লগের শুরুর তারিখ অবশ্যই শেষ তারিখের সমান বা তার আগে হতে হবে।',
      },
      retryAuditLogs: 'অডিট লগ পুনরায় লোড করুন',
      diff: {
        none: 'কিছুই নয়',
        inherit: 'ডিফল্ট',
        recorded: 'নথিভুক্ত',
      },
      table: {
        regionLabel: 'অ্যাডমিন অডিট লগ সারণি',
        colTimestampUtc: 'সময় (UTC)',
        colAction: 'কার্যক্রম',
        colActor: 'সম্পাদনকারী',
        colTarget: 'লক্ষ্যবস্তু',
        colBeforeAfter: 'পূর্ব → পর',
        colRequestId: 'রিকোয়েস্ট আইডি',
        emptyTitle: 'কোনো মিলে যাওয়া অডিট কার্যক্রম নেই',
        emptyDescription:
          'বর্তমান ফিল্টারগুলোর সাথে কোনো প্রশাসনিক অডিট নথি মেলেনি।',
      },
    },
  },
} as const satisfies Widen<typeof enAdmin>;
