import type {
  CheckoutPaymentClaimDto,
  CheckoutWalletAvailability,
  CheckoutWalletInstructionsDto,
  MfsGuideLanguage,
} from '@maevelle/contracts';

export const claimReviewStateLabel: Record<CheckoutPaymentClaimDto['reviewState'], string> = {
  PENDING: 'Awaiting verification',
  UNDER_REVIEW: 'Under review',
  CORRECTION_REQUESTED: 'Correction requested',
  ESCALATED: 'Under senior review',
  RESOLVED: 'Review resolved',
};

export const claimReviewStateLabelBn: Record<CheckoutPaymentClaimDto['reviewState'], string> = {
  PENDING: 'যাচাইয়ের অপেক্ষায়',
  UNDER_REVIEW: 'যাচাই চলছে',
  CORRECTION_REQUESTED: 'সংশোধন প্রয়োজন',
  ESCALATED: 'সিনিয়র রিভিউতে',
  RESOLVED: 'যাচাই সম্পন্ন',
};

export const claimStatusLabel: Record<CheckoutPaymentClaimDto['status'], string> = {
  PENDING_VERIFICATION: 'Pending verification',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

export const claimStatusLabelBn: Record<CheckoutPaymentClaimDto['status'], string> = {
  PENDING_VERIFICATION: 'যাচাই বাকি',
  VERIFIED: 'নিশ্চিত হয়েছে',
  REJECTED: 'বাতিল হয়েছে',
};

export const walletAvailabilityTitle: Record<CheckoutWalletAvailability, string> = {
  AVAILABLE: 'Payment instructions available',
  COD: 'Cash on Delivery',
  POLICY_BLOCKED: 'Payment instructions temporarily unavailable',
  PAYMENT_METHOD_UNAVAILABLE: 'Payment method unavailable',
  DESTINATION_UNAVAILABLE: 'Payment destination unavailable',
  PAYMENT_WINDOW_EXPIRED: 'Payment submission window expired',
  ORDER_CANCELLED: 'Order cancelled',
  PAYMENT_ALREADY_SETTLED: 'Payment fully settled',
  PAYMENT_SUPPORT_REQUIRED: 'Payment support required',
  CLAIM_UNDER_REVIEW: 'Payment claim under review',
};

export const walletAvailabilityMessage: Record<CheckoutWalletAvailability, string> = {
  AVAILABLE:
    'Follow the instructions below to complete your wallet transfer, then enter your Transaction ID or sender mobile number.',
  COD: 'Please have the exact cash amount ready upon delivery by the courier.',
  POLICY_BLOCKED:
    'Wallet transfer collection is currently unavailable. Please contact customer support for assistance.',
  PAYMENT_METHOD_UNAVAILABLE:
    'The selected payment method is not available. Please reach out to customer support with your Order number.',
  DESTINATION_UNAVAILABLE:
    'The merchant receiving wallet is temporarily unavailable. Please do not send money. Contact Maevelle customer support.',
  PAYMENT_WINDOW_EXPIRED:
    'The payment window for this order has expired. If you have already transferred funds, please contact customer support.',
  ORDER_CANCELLED:
    'This order has been cancelled. Please do not send payment. If a transfer was already made, contact support.',
  PAYMENT_ALREADY_SETTLED: 'This order has already been fully paid. No additional payment is due.',
  PAYMENT_SUPPORT_REQUIRED:
    'An exception requires staff assistance. Please contact Maevelle support quoting your Order number.',
  CLAIM_UNDER_REVIEW:
    'Your submitted payment details are being verified by our team. You do not need to send another transfer.',
};

export const walletAvailabilityTitleBn: Record<CheckoutWalletAvailability, string> = {
  AVAILABLE: 'পেমেন্ট নির্দেশনা প্রস্তুত',
  COD: 'ক্যাশ অন ডেলিভারি',
  POLICY_BLOCKED: 'পেমেন্ট নির্দেশনা সাময়িকভাবে বন্ধ',
  PAYMENT_METHOD_UNAVAILABLE: 'পেমেন্ট পদ্ধতি উপলব্ধ নয়',
  DESTINATION_UNAVAILABLE: 'পেমেন্ট নাম্বার সাময়িকভাবে বন্ধ',
  PAYMENT_WINDOW_EXPIRED: 'পেমেন্টের সময়সীমা শেষ',
  ORDER_CANCELLED: 'অর্ডার বাতিল হয়েছে',
  PAYMENT_ALREADY_SETTLED: 'পেমেন্ট সম্পন্ন হয়েছে',
  PAYMENT_SUPPORT_REQUIRED: 'সাপোর্টের সহায়তা প্রয়োজন',
  CLAIM_UNDER_REVIEW: 'পেমেন্ট যাচাই চলছে',
};

export const walletAvailabilityMessageBn: Record<CheckoutWalletAvailability, string> = {
  AVAILABLE: 'নিচের ধাপগুলো অনুসরণ করে পেমেন্ট করুন এবং TrxID অথবা সেন্ডার নাম্বার জমা দিন।',
  COD: 'পণ্য হাতে পাওয়ার সময় ডেলিভারি ম্যানকে সঠিক টাকা পরিশোধ করুন।',
  POLICY_BLOCKED: 'ওয়ালেট পেমেন্ট সাময়িকভাবে বন্ধ আছে। সহায়তার জন্য সাপোর্টে যোগাযোগ করুন।',
  PAYMENT_METHOD_UNAVAILABLE:
    'এই পেমেন্ট পদ্ধতিটি বর্তমানে উপলব্ধ নয়। অর্ডার নাম্বারসহ সাপোর্টে যোগাযোগ করুন।',
  DESTINATION_UNAVAILABLE:
    'রিসিভিং ওয়ালেট নাম্বারটি সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে টাকা পাঠাবেন না — সাপোর্টে যোগাযোগ করুন।',
  PAYMENT_WINDOW_EXPIRED:
    'এই অর্ডারের পেমেন্টের সময়সীমা শেষ হয়ে গেছে। আপনি আগেই টাকা পাঠিয়ে থাকলে সাপোর্টে যোগাযোগ করুন।',
  ORDER_CANCELLED:
    'এই অর্ডারটি বাতিল হয়েছে। অনুগ্রহ করে টাকা পাঠাবেন না। আগেই পাঠিয়ে থাকলে সাপোর্টে যোগাযোগ করুন।',
  PAYMENT_ALREADY_SETTLED: 'এই অর্ডারের সম্পূর্ণ পেমেন্ট ইতিমধ্যেই গৃহীত হয়েছে।',
  PAYMENT_SUPPORT_REQUIRED:
    'অর্ডারটির পেমেন্টে একটি বিশেষ যাচাই প্রয়োজন। অর্ডার নাম্বারসহ সাপোর্টে যোগাযোগ করুন।',
  CLAIM_UNDER_REVIEW:
    'আপনার জমা দেওয়া পেমেন্ট তথ্য আমাদের টিম যাচাই করছে। নতুন করে টাকা পাঠানোর প্রয়োজন নেই।',
};

export const transferActionLabel = (
  action: CheckoutWalletInstructionsDto['transferAction'],
  lang: MfsGuideLanguage = 'en',
): string => {
  switch (action) {
    case 'SEND_MONEY':
      return lang === 'bn' ? 'সেন্ড মানি (Send Money)' : 'Send Money';
    case 'CASH_OUT':
      return lang === 'bn' ? 'ক্যাশ আউট (Cash Out)' : 'Cash Out';
    case 'PAYMENT_QR':
      return lang === 'bn' ? 'পেমেন্ট QR' : 'Payment QR';
    case 'MERCHANT_PAYMENT':
    default:
      return lang === 'bn' ? 'পেমেন্ট (Make Payment)' : 'Make Payment';
  }
};

export const accountTypeLabel = (
  type: CheckoutWalletInstructionsDto['accountType'],
  lang: MfsGuideLanguage = 'en',
): string => {
  switch (type) {
    case 'PERSONAL':
      return lang === 'bn' ? 'পার্সোনাল অ্যাকাউন্ট' : 'Personal Account';
    case 'PERSONAL_RETAIL_ACCOUNT':
      return lang === 'bn' ? 'পার্সোনাল রিটেইল অ্যাকাউন্ট' : 'Personal Retail Account';
    case 'AGENT':
      return lang === 'bn' ? 'এজেন্ট অ্যাকাউন্ট' : 'Agent Account';
    case 'MERCHANT':
    default:
      return lang === 'bn' ? 'মার্চেন্ট অ্যাকাউন্ট' : 'Merchant Account';
  }
};

export function formatCleanBdtCopyValue(amount: string): string {
  const num = Number(amount);
  if (!Number.isFinite(num)) return amount;
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
}

export const dhakaDateTimeFormat = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

export function formatDhakaDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '';
  const parsed = Date.parse(isoString);
  if (!Number.isFinite(parsed)) return '';
  return dhakaDateTimeFormat.format(new Date(parsed));
}
