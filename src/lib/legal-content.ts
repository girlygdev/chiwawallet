import { PRIVACY_EMAIL } from "@/lib/legal";

// The Privacy Notice and Terms of Use wording (legal.md §2, task 8d).
// Drafted by Claude from the spec's outline and short versions, in plain
// language based on the Data Privacy Act (RA 10173); the owner reviews it,
// and a lawyer should before public sign-ups (legal.md fix #4).
//
// Every promise here must stay true in the code (legal.md §3). If you add a
// provider, a field or a feature that changes what's collected, update this
// file, and bump CONSENT_VERSION if the change matters.

/** A paragraph, or a bullet list (an array of items). */
export type LegalBlock = string | string[];

export type LegalSection = { id: string; title: string; body: LegalBlock[] };

export type LegalDoc = {
  title: string;
  /** "The short version": four bullet points. */
  short: string[];
  sections: LegalSection[];
};

export const PRIVACY: LegalDoc = {
  title: "Privacy Notice",
  short: [
    "We only collect what the app needs to work.",
    "We never sell your data or show ads.",
    "You can export or delete everything, any time.",
    "We follow the Data Privacy Act of 2012.",
  ],
  sections: [
    {
      id: "who",
      title: "Who we are",
      body: [
        "Chiwawallet is a free budgeting app that plans your money by payday. It's made and run by Girly Gado, an individual developer in the Philippines. For this notice, she is the personal information controller: the person who decides how your data is used and who answers for it.",
        `Questions or requests about your data: ${PRIVACY_EMAIL}.`,
      ],
    },
    {
      id: "collect",
      title: "What we collect",
      body: [
        "Only what you give us and what the app needs to run:",
        [
          "Your email and the name you'd like us to call you.",
          "Your password, stored only as a secure hash. Nobody can read it, including us. If you sign in with Google, we get your name and email from Google and no password.",
          "The budget you enter: your pay schedule, income sources, bills, savings pots, debts, accounts, categories, transactions and plans.",
          "The date and version of the Privacy Notice you agreed to.",
          "Your settings, like your theme.",
          "Security logs, like sign-in times and IP addresses, kept by our sign-in provider to protect your account.",
        ],
        "We don't ask for government IDs, bank or card numbers, your location or your contacts. Please don't type them into notes or names either.",
      ],
    },
    {
      id: "why",
      title: "Why we use it",
      body: [
        "To run Chiwawallet for you:",
        [
          "to let you sign in and keep your account safe;",
          "to work out your periods, plans, carry-over and Safe to spend;",
          "to send account emails, like confirming your email or resetting your password;",
          "to fix problems you report and keep the app working.",
        ],
        "We don't sell your data, show ads, share it with marketers or use it to build profiles of you.",
      ],
    },
    {
      id: "basis",
      title: "Legal basis",
      body: [
        "We use your data because you agreed to it when you signed up, and because we need it to give you the service you asked for (Section 12 of the Data Privacy Act).",
        "You can withdraw your consent at any time by deleting your account.",
      ],
    },
    {
      id: "where",
      title: "Where it is stored and who helps",
      body: [
        "A few providers help run Chiwawallet. They only handle your data to do their part:",
        [
          "Supabase: stores the database and handles sign-in.",
          "Vercel: hosts the app.",
          "Resend: sends account emails, so it sees your email address.",
          "Cloudflare Turnstile: checks that sign-ups and log-ins come from a person, not a bot. It sees technical details from your browser.",
          "Google: only if you choose Continue with Google, to sign you in.",
        ],
        "Their servers may be outside the Philippines. Each one protects data under its own security and privacy terms.",
        "Only the developer can access account data, and only to help you when you ask, to fix a problem, or when the law requires it.",
      ],
    },
    {
      id: "keep",
      title: "How long we keep it",
      body: [
        [
          "Your data stays while your account is open.",
          "Transactions and plan items you delete are hidden right away and removed for good after 30 days. A plan item you remove from a payday that hasn't ended stays hidden until 30 days after that payday closes, so it doesn't come back.",
          "When you delete your account, your data is erased right away. Copies in our monthly backups are removed within 30 days.",
          "Security logs are kept by our sign-in provider for a limited time, under its own rules.",
        ],
      ],
    },
    {
      id: "rights",
      title: "Your rights",
      body: [
        "Under the Data Privacy Act, you have the right to:",
        [
          "be told how your data is used (this notice);",
          "see your data and get a copy of it;",
          "correct it;",
          "object to its use, or have it blocked or erased;",
          "take it with you, in a format other apps can open;",
          "be compensated for damage caused by misuse of your data;",
          "complain to the National Privacy Commission (privacy.gov.ph).",
        ],
        `Most of this you can do yourself: edit anything in the app, export your data, or delete your account in Settings. For anything else, email ${PRIVACY_EMAIL}. We reply within 15 days.`,
      ],
    },
    {
      id: "security",
      title: "How we protect it",
      body: [
        [
          "Everything travels over an encrypted connection (HTTPS).",
          "Passwords are stored only as secure hashes.",
          "The database lets each account read and change only its own rows.",
          "Only the developer has access to the systems behind the app.",
        ],
        "If a data breach could put you at risk, we'll tell you and the National Privacy Commission within 72 hours of finding out.",
      ],
    },
    {
      id: "changes",
      title: "Changes to this notice",
      body: [
        "If we change this notice, we'll tell you in the app before the change takes effect. If the change matters, we'll ask you to agree again. The date at the top shows when it last changed.",
      ],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: "Terms of Use",
  short: [
    "Chiwawallet is free and is not a bank or financial adviser.",
    "Your data is yours. Export or delete it any time.",
    "Keep your account to yourself and use it fairly.",
    "Philippine law applies.",
  ],
  sections: [
    {
      id: "accept",
      title: "Using Chiwawallet",
      body: [
        "By creating an account, you agree to these terms and to the Privacy Notice. You must be at least 18 years old. If you don't agree, please don't use Chiwawallet.",
      ],
    },
    {
      id: "what",
      title: "What Chiwawallet is",
      body: [
        "Chiwawallet is a free tool for planning your money by payday. It is not a bank or an e-wallet, and it doesn't hold, move or invest your money. It is not a financial adviser.",
        "Every number in it comes from what you enter. The decisions you make with it are your own.",
      ],
    },
    {
      id: "account",
      title: "Your account",
      body: [
        [
          "Keep your password to yourself, and use a strong one.",
          "One person per account.",
          "Use an email you can reach: it's how you reset your password.",
          "If you think someone else got into your account, change your password and tell us.",
        ],
        "You're responsible for what happens in your account.",
      ],
    },
    {
      id: "data",
      title: "Your data",
      body: [
        "Your data is yours. We only use it to run Chiwawallet, as the Privacy Notice explains. You can export it or delete it any time in Settings.",
        "Please don't enter bank or card numbers, government IDs or other people's personal details.",
      ],
    },
    {
      id: "use",
      title: "Fair use",
      body: [
        "Please don't:",
        [
          "try to get into other people's accounts or data;",
          "overload, break or scrape the app, or use bots on it;",
          "use it for anything illegal.",
        ],
        "The demo account is shared with everyone and resets every Sunday, so don't put anything real in it.",
        "We may suspend accounts that break these rules.",
      ],
    },
    {
      id: "free",
      title: "A free service, as is",
      body: [
        "Chiwawallet is free and has no ads. It's provided as is: it may have bugs or downtime, and features may change.",
        "If we ever shut it down, we'll give you at least 30 days' notice so you can export your data.",
      ],
    },
    {
      id: "liability",
      title: "Limits of responsibility",
      body: [
        "As far as Philippine law allows, we aren't responsible for financial decisions you make, for losses from relying on the app's numbers, or for outages. Please double-check important amounts.",
        "Nothing in these terms takes away rights you have under the law that can't be waived.",
      ],
    },
    {
      id: "ending",
      title: "Closing your account",
      body: [
        "You can delete your account at any time in Settings. We may close an account that seriously breaks these terms, and we'll tell you first where we can.",
      ],
    },
    {
      id: "law",
      title: "Changes and governing law",
      body: [
        "If we change these terms, we'll tell you in the app before the change takes effect. Using Chiwawallet after that means you accept the new terms.",
        `These terms follow the laws of the Philippines. Questions: ${PRIVACY_EMAIL}.`,
      ],
    },
  ],
};
