// Single source of truth for the Privacy Policy, Terms & Conditions and Help Center.
// Used by the in-app pages (src/legal/InfoPage.jsx) and by scripts/build-legal-pages.mjs, which
// regenerates public/privacy.html and public/terms.html from it on every build.
//
// Text supports **bold** only. Keep it plain and accurate to what the app really does.

export const LEGAL_META = {
  appName: 'Monthly Planner',
  company: 'FireApps',
  owner: 'Karthick Sethunathan',
  supportEmail: 'admin@fireapps.in',
  website: 'https://www.fireapps.in',
  appUrls: ['monthlyplanner.web.app', 'monthlyplanner.fireapps.in'],
  deleteAccountUrl: 'https://monthlyplanner.web.app/delete-account',
  playSubscriptionsUrl: 'https://play.google.com/store/account/subscriptions?package=com.fireapps.monthlyplanner',
  lastUpdated: 'December 9, 2026',
};

const M = LEGAL_META;

export const PRIVACY_POLICY = {
  id: 'privacy',
  title: 'Privacy Policy',
  intro: `This policy explains what ${M.appName} collects, why, who it is shared with, and the choices you have. In short: we collect only what the app needs to work, we never sell your data, and there are no ads.`,
  sections: [
    {
      id: 'who-we-are',
      title: 'Who we are',
      blocks: [
        { type: 'p', text: `${M.appName} is a habit tracker built and operated by **${M.company}** (${M.owner}), India. It is available as an Android app on Google Play and as a web app at ${M.appUrls.join(' and ')}.` },
        { type: 'p', text: `For any privacy question, write to **${M.supportEmail}**.` },
      ],
    },
    {
      id: 'what-we-collect',
      title: 'Information we collect',
      blocks: [
        { type: 'list', items: [
          '**Account details.** When you sign in with Google or email, we receive your name, email address, profile photo (Google only) and a unique account ID from Firebase Authentication.',
          '**Your planner content.** Habits, daily check-ins, notes you add to a day, daily tasks, badges, XP and your app preferences such as dark mode.',
          '**Subscription details.** Your plan (monthly or yearly), its status and dates, and the reference numbers from Google Play or Razorpay needed to confirm a payment. We never see or store your card, UPI or bank details.',
          '**App and device information.** App version, platform (Android or web), the date you were last active and, if you allow notifications, a push notification token.',
          '**Error reports.** If the app hits an error, it sends the error message, technical details, app version, device or browser type and your account ID and email, so we can find and fix the problem.',
        ] },
        { type: 'p', text: '**Guest mode.** If you use the app as a guest, your habits stay in your browser or device storage only and are not sent to our servers.' },
      ],
    },
    {
      id: 'how-we-use',
      title: 'How we use it',
      blocks: [
        { type: 'list', items: [
          'To run the app: save your habits, sync them across your devices and show your progress, streaks and charts.',
          'To manage Premium: confirm payments, unlock features and show your renewal or expiry date.',
          'To show today\'s habits in the Android home screen widget (stored on your device).',
          'To send service announcements and reminders you can see in the app\'s notification inbox and, if allowed, as push notifications.',
          'To answer support requests and to find and fix bugs and crashes.',
        ] },
        { type: 'p', text: 'We do not use your data for advertising, and we do not build marketing profiles.' },
      ],
    },
    {
      id: 'sharing',
      title: 'Who we share it with',
      blocks: [
        { type: 'p', text: 'We **never sell or rent** your personal data. It is shared only with the services that run the app for us:' },
        { type: 'list', items: [
          '**Google Firebase** (Google Cloud): sign-in, database, hosting, server functions and push notifications.',
          '**Google Play**: subscriptions bought in the Android app.',
          '**Razorpay**: subscriptions bought on the website.',
        ] },
        { type: 'p', text: 'Each of these processes data under its own privacy policy. We may also disclose information if the law requires it.' },
      ],
    },
    {
      id: 'security',
      title: 'Storage and security',
      blocks: [
        { type: 'p', text: 'Your data is stored in Google Cloud Firestore. It is encrypted in transit (HTTPS/TLS) and encrypted at rest by Google Cloud. Database rules make sure only you can read your planner, and payment status can only be changed by our server after the payment is verified.' },
      ],
    },
    {
      id: 'retention',
      title: 'How long we keep it',
      blocks: [
        { type: 'p', text: 'We keep your account and planner data for as long as you have an account. Error reports are kept only as long as they are useful for fixing problems. Payment records may be kept longer where tax or accounting law requires it.' },
      ],
    },
    {
      id: 'your-choices',
      title: 'Your choices and rights',
      blocks: [
        { type: 'list', items: [
          '**Edit or delete** any habit, note or task in the app at any time.',
          '**Update your profile** (name and date of birth) from Personal Information.',
          '**Turn off push notifications** in your phone\'s settings.',
          '**Get a copy or correction** of your data by writing to us.',
        ] },
      ],
    },
    {
      id: 'delete-account',
      title: 'Deleting your account',
      blocks: [
        { type: 'p', text: `Request deletion at **${M.deleteAccountUrl.replace('https://', '')}** or email **${M.supportEmail}** from your account's email address with the subject "Account Deletion Request". We verify the request and permanently delete your account and planner data within **7 business days**. Deleted data cannot be recovered.` },
        { type: 'p', text: 'Deleting your account does not cancel a Google Play subscription. Cancel it in Google Play first so you are not charged again.' },
        { type: 'table', head: ['Data', 'What happens'], rows: [
          ['Account (name, email, account ID)', 'Permanently deleted'],
          ['Habits, check-ins, notes, tasks, badges', 'Permanently deleted'],
          ['Push token and device data', 'Removed'],
          ['Payment and tax records', 'Kept only as long as the law requires'],
        ] },
      ],
    },
    {
      id: 'children',
      title: 'Children',
      blocks: [
        { type: 'p', text: `${M.appName} is not meant for children under 13, and we do not knowingly collect their data. If you believe a child has given us personal data, contact us and we will delete it.` },
      ],
    },
    {
      id: 'changes',
      title: 'Changes to this policy',
      blocks: [
        { type: 'p', text: 'If we change this policy, we will update the date at the top of this page. For important changes, we will also let you know in the app.' },
      ],
    },
  ],
};

export const TERMS = {
  id: 'terms',
  title: 'Terms & Conditions',
  intro: `These terms are the agreement between you and ${M.company} for using ${M.appName}. Please read them; by using the app you accept them.`,
  sections: [
    {
      id: 'about',
      title: 'About these terms',
      blocks: [
        { type: 'p', text: `${M.appName} (the "app") is provided by **${M.company}**, operated by ${M.owner}, India (contact: ${M.supportEmail}). These terms cover the Android app, the web app at ${M.appUrls.join(' and ')}, and related services. Our Privacy Policy explains how we handle your data.` },
      ],
    },
    {
      id: 'account',
      title: 'Your account',
      blocks: [
        { type: 'list', items: [
          'You can sign in with Google or email, or try the app as a guest.',
          'Keep your sign-in details safe. You are responsible for activity on your account.',
          `Tell us at ${M.supportEmail} if you think someone else has accessed your account.`,
          'You must be at least 13 years old to use the app.',
        ] },
      ],
    },
    {
      id: 'free-premium',
      title: 'Free plan and Premium',
      blocks: [
        { type: 'p', text: 'The free plan lets you track up to 4 habits. **Premium** unlocks unlimited habits, Daily Tasks, progress analytics and charts, and dark mode. Premium is offered as a monthly or a yearly subscription. The price is shown in the app before you pay.' },
      ],
    },
    {
      id: 'billing',
      title: 'Billing and automatic renewal',
      blocks: [
        { type: 'list', items: [
          '**In the Android app**, payments are handled by Google Play and follow Google Play\'s terms.',
          '**On the website**, payments are handled by Razorpay using an auto-pay mandate.',
          'Subscriptions **renew automatically** at the end of each month or year until you cancel.',
          'Prices include applicable taxes where required. If a price changes, the store will tell you before it applies to your subscription.',
        ] },
      ],
    },
    {
      id: 'cancellation',
      title: 'Cancelling',
      blocks: [
        { type: 'list', items: [
          '**Google Play:** Play Store → profile → Payments & subscriptions → Subscriptions, or Manage Subscription in the app.',
          '**Website (Razorpay):** Manage Subscription → Cancel Subscription in the app.',
          'After you cancel, you will not be charged again and Premium stays active until the end of the period you already paid for.',
          'A cancelled Google Play subscription can be restored from Google Play before it ends.',
        ] },
      ],
    },
    {
      id: 'refunds',
      title: 'Refunds',
      blocks: [
        { type: 'list', items: [
          '**Google Play purchases** are refunded under Google Play\'s refund policy. You can request a refund from Google Play, or contact us and we will help.',
          `**Website purchases** (Razorpay): email ${M.supportEmail} with your registered email and payment details. Each request is reviewed individually, and approved refunds are returned to the original payment method.`,
        ] },
      ],
    },
    {
      id: 'acceptable-use',
      title: 'Acceptable use',
      blocks: [
        { type: 'p', text: 'Please do not:' },
        { type: 'list', items: [
          'Copy, reverse-engineer or resell the app.',
          'Try to get around payments, security or usage limits.',
          'Use the app for anything unlawful or to harm others.',
        ] },
        { type: 'p', text: 'We may suspend accounts that break these rules.' },
      ],
    },
    {
      id: 'ownership',
      title: 'Ownership',
      blocks: [
        { type: 'p', text: `Your habits, notes and tasks belong to you. The app itself, including its design, code and logo, belongs to ${M.company}. We give you a personal, non-transferable licence to use it.` },
      ],
    },
    {
      id: 'availability',
      title: 'Availability and liability',
      blocks: [
        { type: 'p', text: `We work hard to keep the app running and your data safe, but the app is provided "as is", without guarantees that it will always be available or error-free. To the extent the law allows, ${M.company} is not liable for indirect or consequential losses. Nothing in these terms limits rights you have under consumer protection law.` },
      ],
    },
    {
      id: 'ending',
      title: 'Ending your use',
      blocks: [
        { type: 'p', text: 'You can stop using the app and delete your account at any time (see the Privacy Policy). Deleting your account does not cancel a store subscription; cancel it first.' },
      ],
    },
    {
      id: 'law',
      title: 'Governing law',
      blocks: [
        { type: 'p', text: 'These terms are governed by the laws of India. Disputes are subject to the courts of Tamil Nadu, India.' },
      ],
    },
    {
      id: 'changes',
      title: 'Changes to these terms',
      blocks: [
        { type: 'p', text: 'We may update these terms. The date at the top shows the latest version, and we will tell you in the app about important changes. Continuing to use the app means you accept the updated terms.' },
      ],
    },
  ],
};

export const HELP_CENTER = {
  id: 'help',
  title: 'Help Center',
  intro: 'Answers to common questions. Can\'t find what you need? Write to us and we\'ll reply.',
  categories: [
    {
      id: 'getting-started',
      icon: '🚀',
      title: 'Getting started',
      faqs: [
        { q: 'How do I add a habit?', a: 'Tap **Add Habit** above the matrix, type the habit and choose how often: every day, a number of days per week, or a number of days per month. It appears in this month\'s matrix straight away.' },
        { q: 'How do I mark a habit as done?', a: 'Tap the box for that habit and day. Tap again to undo. Future days stay locked until they arrive.' },
        { q: 'Can I add a note to a day?', a: 'Yes. Double-tap a day\'s box to record a note or a reason, for example why you skipped it.' },
        { q: 'What does "Finish This Month" do?', a: 'It locks the month so your results are final and counts towards your badges. You can unlock it again with **Unlock Month** if you need to make a change.' },
        { q: 'Do my habits carry over to next month?', a: 'Yes. When you open a new month, your habits from the previous month are copied over, with all boxes empty.' },
      ],
    },
    {
      id: 'progress',
      icon: '📈',
      title: 'Progress, XP and badges',
      faqs: [
        { q: 'How do XP and levels work?', a: 'You earn XP for completing habits. XP adds up to levels, shown at the top of the planner.' },
        { q: 'Where are my badges?', a: 'Open the menu and choose **My Badges** to see the badges you have earned and the ones still to unlock.' },
        { q: 'Where can I see charts?', a: 'Below the matrix: the monthly progress rings, a heatmap and a trend chart. The detailed analytics are part of Premium.' },
      ],
    },
    {
      id: 'premium',
      icon: '👑',
      title: 'Premium and billing',
      faqs: [
        { q: 'What do I get with Premium?', a: 'Unlimited habits (free is up to 4), Daily Tasks, full progress analytics and charts, and dark mode.' },
        { q: 'I paid but Premium is not active', a: 'On Android, open **Go Premium** and tap **Restore Purchases**. It checks Google Play and turns Premium on. If it still doesn\'t work, email us your Google Play order ID (it starts with GPA.).' },
        { q: 'How do I cancel my subscription?', a: 'Open the menu → **Manage Subscription**. Google Play subscriptions are cancelled in Google Play; website subscriptions can be cancelled right there. You keep Premium until the end of the period you paid for.' },
        { q: 'I cancelled by mistake. Can I undo it?', a: 'For Google Play, yes: open **Manage Subscription** and tap **Resubscribe in Google Play** before your Premium ends. Nothing is charged until your next renewal date.' },
        { q: 'How do refunds work?', a: 'Google Play purchases follow Google Play\'s refund policy; you can request one from Google Play or ask us to help. For website purchases, email us and we\'ll review it.' },
        { q: 'Where are my receipts?', a: 'Google Play emails a receipt to your Google account and keeps your order history under Payments & subscriptions. Razorpay emails receipts to your registered email.' },
      ],
    },
    {
      id: 'app',
      icon: '📱',
      title: 'Widget and notifications',
      faqs: [
        { q: 'How do I add the home screen widget?', a: 'On Android, long-press your home screen → Widgets → Monthly Planner. It shows today\'s habits and you can tick them off from the widget.' },
        { q: 'The widget isn\'t updating', a: 'Open the app once; it refreshes the widget with today\'s habits. Make sure battery saver isn\'t restricting Monthly Planner.' },
        { q: 'I\'m not getting notifications', a: 'Allow notifications for Monthly Planner in your phone\'s Settings → Apps → Monthly Planner → Notifications. Announcements also appear under the 🔔 bell in the app.' },
      ],
    },
    {
      id: 'account',
      icon: '🔐',
      title: 'Account and data',
      faqs: [
        { q: 'How do I change my name?', a: 'Open the menu (☰) and tap your name at the top to open **Personal Information**, then save your changes.' },
        { q: 'Is my data synced across devices?', a: 'Yes, when you are signed in. Sign in with the same account on any device and your planner is there. Guest mode keeps data on that device only.' },
        { q: 'Is my data private?', a: 'Yes. Only you can read your planner, we never sell data and there are no ads. See the Privacy Policy for details.' },
        { q: 'How do I delete my account?', a: `Visit ${M.deleteAccountUrl.replace('https://', '')} or email us from your account's email address. Your account and data are permanently deleted within 7 business days. Cancel any Google Play subscription first.` },
      ],
    },
  ],
};

export const ABOUT = {
  id: 'about',
  title: 'About',
  intro: `${M.appName} helps you build better habits, one day at a time: plan your month, tick off each day and watch your streaks grow.`,
  features: [
    { icon: '🗓️', title: 'Monthly habit matrix', text: 'See every habit and every day of the month on one grid.' },
    { icon: '🔥', title: 'Streaks, XP and badges', text: 'Level up and earn badges as you stay consistent.' },
    { icon: '📈', title: 'Progress insights', text: 'Rings, heatmaps and trend charts show how you are doing.' },
    { icon: '✅', title: 'Daily tasks', text: 'A simple to-do list for the things that matter today.' },
    { icon: '📱', title: 'Home screen widget', text: 'Tick off today\'s habits without opening the app (Android).' },
    { icon: '☁️', title: 'Sync everywhere', text: 'Your planner is saved to your account and available on any device.' },
  ],
  maker: `${M.appName} is made in India by **${M.company}**, a small studio building simple, privacy-friendly apps. No ads, and your data is never sold.`,
};

export const LEGAL_PAGES = { privacy: PRIVACY_POLICY, terms: TERMS, help: HELP_CENTER, about: ABOUT };
