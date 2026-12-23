export type MfsProvider = 'BKASH' | 'NAGAD';

export const mfsAccountTypes = [
  'PERSONAL',
  'PERSONAL_RETAIL_ACCOUNT',
  'MERCHANT',
  'AGENT',
] as const;
export type MfsAccountType = (typeof mfsAccountTypes)[number];

export const mfsTransferActions = [
  'SEND_MONEY',
  'MERCHANT_PAYMENT',
  'PAYMENT_QR',
  'CASH_OUT',
  'UNVERIFIED',
] as const;
export type MfsTransferAction = (typeof mfsTransferActions)[number];

export type MfsResolvedTransferAction = Exclude<MfsTransferAction, 'UNVERIFIED'>;
export type MfsGuideLanguage = 'en' | 'bn';

export interface MfsGuideContent {
  readonly providerLabel: string;
  readonly accountTypeLabel: string;
  readonly actionLabel: string;
  readonly ussdCode: string;
  readonly referenceLabel: string;
  readonly feeNote: string;
  readonly appSteps: readonly string[];
  readonly ussdSteps: readonly string[];
}

export function defaultTransferActionForAccountType(
  accountType: MfsAccountType,
): MfsResolvedTransferAction {
  switch (accountType) {
    case 'PERSONAL':
      return 'SEND_MONEY';
    case 'PERSONAL_RETAIL_ACCOUNT':
    case 'MERCHANT':
      return 'MERCHANT_PAYMENT';
    case 'AGENT':
      return 'CASH_OUT';
  }
}

export function isValidAccountActionPair(
  accountType: MfsAccountType,
  transferAction: MfsTransferAction,
): boolean {
  switch (accountType) {
    case 'PERSONAL':
      return transferAction === 'SEND_MONEY';
    case 'PERSONAL_RETAIL_ACCOUNT':
    case 'MERCHANT':
      return transferAction === 'MERCHANT_PAYMENT' || transferAction === 'PAYMENT_QR';
    case 'AGENT':
      return transferAction === 'CASH_OUT';
  }
}

export const mfsAccountTypeOptionSummary: Record<
  MfsAccountType,
  {
    readonly label: string;
    readonly action: MfsResolvedTransferAction;
    readonly actionLabel: string;
    readonly description: string;
  }
> = {
  PERSONAL: {
    label: 'Personal Account',
    action: 'SEND_MONEY',
    actionLabel: 'Send Money',
    description: 'Standard personal SIM wallet. Customers choose Send Money.',
  },
  PERSONAL_RETAIL_ACCOUNT: {
    label: 'Personal Retail Account (PRA)',
    action: 'MERCHANT_PAYMENT',
    actionLabel: 'Make Payment',
    description: 'Micro-merchant wallet without trade license. Customers choose Payment.',
  },
  MERCHANT: {
    label: 'Merchant Account',
    action: 'MERCHANT_PAYMENT',
    actionLabel: 'Make Payment',
    description: 'Registered business merchant wallet. Customers choose Payment (not Cash Out).',
  },
  AGENT: {
    label: 'Agent Account',
    action: 'CASH_OUT',
    actionLabel: 'Cash Out',
    description: 'Agent liquidity account. Customers choose Cash Out.',
  },
};

export function getMfsGuide(
  provider: MfsProvider,
  accountType: MfsAccountType,
  lang: MfsGuideLanguage,
): MfsGuideContent {
  const isBkash = provider === 'BKASH';
  const ussd = isBkash ? '*247#' : '*167#';
  const providerEn = isBkash ? 'bKash' : 'Nagad';
  const providerBn = isBkash ? 'বিকাশ' : 'নগদ';

  if (lang === 'bn') {
    if (accountType === 'PERSONAL') {
      return {
        providerLabel: providerBn,
        accountTypeLabel: 'পার্সোনাল অ্যাকাউন্ট',
        actionLabel: 'সেন্ড মানি (Send Money)',
        ussdCode: ussd,
        referenceLabel: 'রেফারেন্স (অর্ডার নাম্বার)',
        feeNote: 'সঠিক অঙ্কের টাকা সেন্ড মানি করুন। প্রয়োজনে সেন্ড মানি চার্জ আলাদা থাকতে পারে।',
        appSteps: [
          `${providerBn} অ্যাপ খুলুন এবং "Send Money" (সেন্ড মানি) সিলেক্ট করুন।`,
          'উপরে দেওয়া রিসিভিং নাম্বারটি কপি করে বসান।',
          'সঠিক অর্ডার অ্যামাউন্ট লিখুন এবং Reference-এ অর্ডার নাম্বার দিন।',
          'PIN দিয়ে পেমেন্ট সম্পন্ন করুন।',
          'কনফার্মেশন SMS/অ্যাপ থেকে TrxID (অথবা আপনার পাঠানো নাম্বার) নিচে জমা দিন।',
        ],
        ussdSteps: [
          `${ussd} ডায়াল করুন।`,
          isBkash ? '1. Send Money সিলেক্ট করুন।' : '2. Send Money সিলেক্ট করুন।',
          'রিসিভিং নাম্বারটি দিন।',
          'সঠিক অর্ডার অ্যামাউন্ট দিন।',
          'Reference হিসেবে অর্ডার নাম্বার দিন ও PIN দিয়ে কনফার্ম করুন।',
          'প্রাপ্ত SMS থেকে TrxID (অথবা আপনার নাম্বার) নিচে দিন।',
        ],
      };
    }

    if (accountType === 'AGENT') {
      return {
        providerLabel: providerBn,
        accountTypeLabel: 'এজেন্ট অ্যাকাউন্ট',
        actionLabel: 'ক্যাশ আউট (Cash Out)',
        ussdCode: ussd,
        referenceLabel: 'রেফারেন্স (অর্ডার নাম্বার)',
        feeNote: 'এটি একটি এজেন্ট নাম্বার — শুধু "Cash Out" করুন এবং সঠিক অ্যামাউন্ট পাঠান।',
        appSteps: [
          `${providerBn} অ্যাপ খুলুন এবং "Cash Out" (ক্যাশ আউট) সিলেক্ট করুন।`,
          'উপরে দেওয়া এজেন্ট নাম্বারটি কপি করে বসান।',
          'সঠিক অর্ডার অ্যামাউন্ট লিখুন।',
          'PIN দিয়ে ক্যাশ আউট সম্পন্ন করুন।',
          'SMS/রিসিট থেকে TrxID (অথবা আপনার পাঠানো নাম্বার) নিচে জমা দিন।',
        ],
        ussdSteps: [
          `${ussd} ডায়াল করুন।`,
          isBkash ? '5. Cash Out → From Agent সিলেক্ট করুন।' : '1. Cash Out সিলেক্ট করুন।',
          'উপরের এজেন্ট নাম্বারটি দিন।',
          'সঠিক অর্ডার অ্যামাউন্ট দিন ও PIN দিয়ে কনফার্ম করুন।',
          'প্রাপ্ত SMS থেকে TrxID (অথবা আপনার নাম্বার) নিচে দিন।',
        ],
      };
    }

    const isPra = accountType === 'PERSONAL_RETAIL_ACCOUNT';
    return {
      providerLabel: providerBn,
      accountTypeLabel: isPra ? 'পার্সোনাল রিটেইল অ্যাকাউন্ট' : 'মার্চেন্ট অ্যাকাউন্ট',
      actionLabel: 'পেমেন্ট (Make Payment)',
      ussdCode: ussd,
      referenceLabel: 'রেফারেন্স / কাউন্টার নং',
      feeNote: 'এটি একটি মার্চেন্ট পেমেন্ট — সাধারণত কাস্টমারের কোনো অতিরিক্ত চার্জ নেই।',
      appSteps: [
        `${providerBn} অ্যাপ খুলুন এবং "Make Payment" / "Payment" সিলেক্ট করুন।`,
        'উপরে দেওয়া নাম্বারটি কপি করে বসান (প্রাপকের নাম মিলিয়ে নিন)।',
        'সঠিক অর্ডার অ্যামাউন্ট লিখুন এবং Reference-এ অর্ডার নাম্বার দিন।',
        'PIN দিয়ে পেমেন্ট সম্পন্ন করুন।',
        'SMS/অ্যাপ থেকে TrxID (অথবা আপনার পাঠানো নাম্বার) নিচে জমা দিন।',
      ],
      ussdSteps: [
        `${ussd} ডায়াল করুন।`,
        isBkash ? '4. Payment সিলেক্ট করুন।' : '4. Payment সিলেক্ট করুন।',
        'রিসিভিং মার্চেন্ট নাম্বারটি দিন।',
        'সঠিক অর্ডার অ্যামাউন্ট দিন।',
        'Reference-এ অর্ডার নাম্বার ও Counter No চাইলে 1 দিন।',
        'PIN দিয়ে কনফার্ম করুন এবং SMS থেকে TrxID নিচে জমা দিন।',
      ],
    };
  }

  // English
  if (accountType === 'PERSONAL') {
    return {
      providerLabel: providerEn,
      accountTypeLabel: 'Personal Account',
      actionLabel: 'Send Money',
      ussdCode: ussd,
      referenceLabel: 'Reference (Order No.)',
      feeNote: 'Please send the exact order amount. Any provider Send Money fee applies separately.',
      appSteps: [
        `Open the ${providerEn} app and tap "Send Money".`,
        'Copy and paste the receiving number shown above.',
        'Enter the exact order amount and put your Order Number as the reference.',
        'Confirm the transfer with your PIN.',
        'Enter the TrxID from your SMS/receipt (or your sender mobile number) below.',
      ],
      ussdSteps: [
        `Dial ${ussd} on your phone.`,
        isBkash ? 'Select 1. Send Money.' : 'Select 2. Send Money.',
        'Enter the receiving number shown above.',
        'Enter the exact order amount.',
        'Enter your Order Number as reference and confirm with your PIN.',
        'Copy the TrxID from the confirmation SMS and submit it below.',
      ],
    };
  }

  if (accountType === 'AGENT') {
    return {
      providerLabel: providerEn,
      accountTypeLabel: 'Agent Account',
      actionLabel: 'Cash Out',
      ussdCode: ussd,
      referenceLabel: 'Reference (Order No.)',
      feeNote: 'This is an Agent account — use "Cash Out" only and send the exact order amount.',
      appSteps: [
        `Open the ${providerEn} app and tap "Cash Out".`,
        'Copy and paste the agent number shown above.',
        'Enter the exact order amount.',
        'Confirm with your PIN.',
        'Enter the TrxID from your SMS/receipt (or your sender mobile number) below.',
      ],
      ussdSteps: [
        `Dial ${ussd} on your phone.`,
        isBkash ? 'Select 5. Cash Out → From Agent.' : 'Select 1. Cash Out.',
        'Enter the agent number shown above.',
        'Enter the exact order amount and confirm with your PIN.',
        'Copy the TrxID from the confirmation SMS and submit it below.',
      ],
    };
  }

  const isPra = accountType === 'PERSONAL_RETAIL_ACCOUNT';
  return {
    providerLabel: providerEn,
    accountTypeLabel: isPra ? 'Personal Retail Account' : 'Merchant Account',
    actionLabel: 'Make Payment',
    ussdCode: ussd,
    referenceLabel: 'Reference / Counter No.',
    feeNote: 'This is a merchant payment — typically no extra fee is charged to the customer.',
    appSteps: [
      `Open the ${providerEn} app and tap "Make Payment" / "Payment".`,
      'Copy and paste the receiving number above and confirm the recipient name.',
      'Enter the exact order amount and put your Order Number as the reference.',
      'Confirm the payment with your PIN.',
      'Enter the TrxID from your SMS/receipt (or your sender mobile number) below.',
    ],
    ussdSteps: [
      `Dial ${ussd} on your phone.`,
      'Select 4. Payment.',
      'Enter the receiving merchant number shown above.',
      'Enter the exact order amount.',
      'Enter your Order Number as reference (Counter No. 1 if asked).',
      'Confirm with your PIN and submit the TrxID from the SMS below.',
    ],
  };
}

export function buildMfsInstructions(
  provider: MfsProvider,
  accountType: MfsAccountType,
  recipientName: string,
): string {
  const guide = getMfsGuide(provider, accountType, 'en');
  const trimmedName = recipientName.trim() || 'Maevelle';
  return [
    `Open ${guide.providerLabel} (or dial ${guide.ussdCode}) and choose ${guide.actionLabel}.`,
    `Verify the recipient (${trimmedName}) and pay the exact order amount to the receiving number shown.`,
    'Enter your Order Number as the reference if requested, then save your Transaction ID (TrxID) or sender mobile number and submit it for verification.',
  ].join(' ');
}
