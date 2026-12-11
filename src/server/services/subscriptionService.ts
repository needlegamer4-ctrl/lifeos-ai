import { z } from 'zod';
import type { PlanDefinition, PlanTier } from '../../shared/types.ts';

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    tier: 'free',
    name: 'Starter',
    audience: 'For personal daily organization',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    dailyAiLimit: 15,
    features: [
      '15 AI Assistant requests per day',
      'Smart task manager & recurring schedules',
      'Daily, weekly & monthly calendar',
      'Up to 3 active study plans & habit streaks',
    ],
  },
  {
    tier: 'monthly',
    name: 'LIFEOS Pro Monthly',
    audience: 'For high-output professionals & students',
    priceMonthlyUsd: 14.99,
    priceYearlyUsd: 179.88,
    dailyAiLimit: 500,
    features: [
      '500 AI Assistant requests per day',
      'Voice input & natural speech synthesis',
      'AI task prioritization & exam quiz generator',
      'Unlimited study plans, habits & analytics export',
    ],
  },
  {
    tier: 'yearly',
    name: 'LIFEOS Pro Yearly',
    audience: 'Save 33% with annual billing',
    priceMonthlyUsd: 9.99,
    priceYearlyUsd: 119.88,
    dailyAiLimit: 1500,
    features: [
      '1,500 AI Assistant requests per day',
      'Priority Gemini reasoning & voice output',
      'Cross-platform sync across Web, iOS & Android',
      'Full productivity archive & JSON/CSV export',
    ],
  },
];

export const VerifyReceiptSchema = z.object({
  provider: z.enum(['google_play', 'apple_iap', 'stripe']),
  planTier: z.enum(['monthly', 'yearly']),
  receiptOrToken: z.string().min(8).max(4096),
});

export function getPlanLimit(tier: PlanTier): number {
  return PLAN_CATALOG.find((p) => p.tier === tier)?.dailyAiLimit ?? 15;
}

export async function verifyPurchaseReceipt(input: z.infer<typeof VerifyReceiptSchema>): Promise<{
  verified: boolean;
  code: string;
  message: string;
  planTier?: PlanTier;
}> {
  if (input.provider === 'stripe') {
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (!stripeKey) {
      return {
        verified: false,
        code: 'BILLING_PROVIDER_NOT_CONFIGURED',
        message:
          'Stripe checkout verification requires STRIPE_SECRET_KEY configured in server secrets. No simulated payment was processed.',
      };
    }

    const res = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(input.receiptOrToken)}`,
      {
        headers: { Authorization: `Bearer ${stripeKey}` },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      return {
        verified: false,
        code: 'INVALID_STRIPE_SESSION',
        message: 'Unable to verify Stripe session with billing provider.',
      };
    }
    const session = (await res.json()) as { payment_status?: string };
    if (session.payment_status === 'paid') {
      return {
        verified: true,
        code: 'VERIFIED',
        message: 'Stripe subscription payment verified.',
        planTier: input.planTier,
      };
    }
    return {
      verified: false,
      code: 'PAYMENT_INCOMPLETE',
      message: 'Stripe checkout session has not completed payment.',
    };
  }

  if (input.provider === 'google_play') {
    if (!process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
      return {
        verified: false,
        code: 'BILLING_PROVIDER_NOT_CONFIGURED',
        message:
          'Google Play Billing server verification requires GOOGLE_PLAY_SERVICE_ACCOUNT_JSON configured in server secrets. Purchase verification cannot be simulated.',
      };
    }
    return {
      verified: false,
      code: 'GOOGLE_PLAY_VERIFICATION_REQUIRED',
      message: 'Submit signed Google Play purchase token from the Android release build.',
    };
  }

  if (!process.env.APPLE_APP_STORE_SHARED_SECRET) {
    return {
      verified: false,
      code: 'BILLING_PROVIDER_NOT_CONFIGURED',
      message:
        'Apple App Store IAP verification requires APPLE_APP_STORE_SHARED_SECRET configured in server secrets. Purchase verification cannot be simulated.',
    };
  }

  return {
    verified: false,
    code: 'APPLE_VERIFICATION_REQUIRED',
    message: 'Submit signed App Store JWS transaction from the iOS release build.',
  };
}
