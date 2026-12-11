import React from 'react';
import { X } from 'lucide-react';

interface LegalModalProps {
  doc: 'privacy' | 'terms' | null;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ doc, onClose }) => {
  if (!doc) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {doc === 'privacy' ? 'LIFEOS AI Privacy Policy' : 'LIFEOS AI Terms of Service'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal document"
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {doc === 'privacy' ? (
            <>
              <p>
                <strong>Effective Date:</strong> December 2026
              </p>
              <p>
                LIFEOS AI stores your tasks, calendar events, study plans, goals, and conversation threads under strict user-isolated cloud access policies. Only your authenticated, email-verified account can read or modify your personal workspace records.
              </p>
              <p>
                <strong>AI Processing:</strong> Prompts and workspace summaries sent to the LIFEOS AI Assistant are routed through our secure server-side API and never expose API credentials in client code. We do not sell your personal productivity data to third parties.
              </p>
              <p>
                <strong>Your Rights:</strong> You may export a complete JSON copy of your records or permanently delete your account and all associated subcollections directly from the Privacy & Feedback tab in Profile.
              </p>
            </>
          ) : (
            <>
              <p>
                <strong>1. Service Scope:</strong> LIFEOS AI provides intelligent scheduling, task prioritization, study planning, and habit tracking across web, PWA, iOS, and Android platforms.
              </p>
              <p>
                <strong>2. Subscriptions & Verification:</strong> Paid tiers (Pro Monthly and Pro Yearly) expand daily AI request quotas and unlock advanced study/voice features. Store purchases are verified strictly via Google Play Billing, Apple App Store IAP, or Stripe Checkout server verification.
              </p>
              <p>
                <strong>3. Acceptable Use:</strong> Users are responsible for maintaining the security of their sign-in credentials and complying with applicable laws when using AI-assisted planning tools.
              </p>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
