# LIFEOS AI — Setup & Multi-Platform Deployment Guide

## 1. Environment Variables
Configure the following server-side secrets (never expose in client bundles):
- `GEMINI_API_KEY`: Server-side Gemini API key (`@google/genai`).
- `APP_URL`: Public hosted URL of the backend/web application.
- `STRIPE_SECRET_KEY` *(optional)*: Required for live Web Stripe Checkout verification.
- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` *(optional)*: Required for live Android Google Play Billing receipt verification.
- `APPLE_APP_STORE_SHARED_SECRET` *(optional)*: Required for live iOS Apple In-App Purchase verification.

## 2. Web & Progressive Web App (PWA)
```bash
npm install
npm run test       # Run security rules & backend API tests
npm run lint       # TypeScript type-check
npm run build      # Generates production Vite + Workbox PWA bundle in dist/
npm run start      # Serves production Express API + dist/ on port 3000
```

## 3. Firebase Security Rules Deployment
```bash
npx eslint firestore.rules
firebase deploy --only firestore:rules
```

## 4. Android & iOS Mobile Releases (Expo EAS)
Inside `/mobile`:
```bash
cd mobile && npm install
# Android APK (direct testing & distribution)
npm run build:android:apk
# Android App Bundle (.aab for Google Play Store)
npm run build:android:aab
# iOS Production Archive (App Store Connect)
npm run build:ios:release
```
Set `EXPO_PUBLIC_API_URL` in EAS secrets to your production web/API server URL before triggering mobile builds.
