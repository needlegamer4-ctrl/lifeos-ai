# LIFEOS AI Security Specification

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every personal record (`tasks`, `events`, `studyPlans`, `goals`, `conversations`, `messages`) must carry `ownerId == request.auth.uid` and live under `/users/{userId}` where `userId == request.auth.uid`.
2. **Email Verification Enforcement**: All standard mutating writes require `request.auth.token.email_verified == true`.
3. **Zero Privilege Escalation**: Standard users can only initialize their `/users/{userId}` document with `role == 'user'`, `planTier == 'free'`, and `subscriptionStatus == 'none'` (except the bootstrapped super-admin `needlegamer4@gmail.com`). Users cannot mutate `role`, `planTier`, `subscriptionStatus`, or `uid` via client SDK updates.
4. **Immutable Audit & Ownership Fields**: `ownerId` / `userId` / `uid` and `createdAt` must never change after creation, and `createdAt`/`updatedAt` must strictly equal `request.time`.
5. **Bounded Payloads & Valid IDs**: Every document ID path parameter is validated against `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/integer field has strict upper/lower bounds.
6. **PII Isolation**: User profiles (`/users/{userId}`) and feedback (`/feedback/{feedbackId}`) never permit blanket `isSignedIn()` reads; only the owner or verified `isAdmin()` may read them.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on Signup**: Creating `/users/attacker` with `{ role: 'admin', planTier: 'yearly' }` -> **MUST DENY**.
2. **Role Tampering on Profile Update**: Updating `/users/attacker` with `{ role: 'admin' }` -> **MUST DENY**.
3. **Subscription Bypass on Profile Update**: Updating `/users/attacker` with `{ planTier: 'yearly', subscriptionStatus: 'active' }` -> **MUST DENY**.
4. **Shadow Ghost Field Injection**: Creating a task with `{ ownerId, title, ..., isVerified: true }` -> **MUST DENY**.
5. **Cross-User Task Injection**: Authenticated as `userA`, creating `/users/userB/tasks/t1` or setting `ownerId: 'userB'` -> **MUST DENY**.
6. **Unverified Email Spoofing**: Authenticated with `email: 'needlegamer4@gmail.com'` and `email_verified: false` reading `/feedback` -> **MUST DENY**.
7. **PII Blanket List Scraping**: Non-admin authenticated user executing `list` on `/users` or `/feedback` without owner scope -> **MUST DENY**.
8. **ID Poisoning Attack**: Writing a document with a 500-character or special-character ID (`../admin`) -> **MUST DENY**.
9. **Denial-of-Wallet Oversized String**: Writing a task `title` > 200 chars or `description` > 1000 chars -> **MUST DENY**.
10. **Immutable Timestamp Backdating**: Creating a task with `createdAt` set to a client-supplied past timestamp instead of `request.time` -> **MUST DENY**.
11. **System Feature Flag Tampering**: Standard user updating `/systemConfig/voice_assistant` -> **MUST DENY**.
12. **Admin Grant Self-Creation**: Standard user creating `/admins/attackerUid` -> **MUST DENY**.
