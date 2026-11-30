# Test MediFind on Android

## Customer APK

Install `output/apk/MediFind-customer-supabase-2026-11-29.apk` on the phone. The customer app connects to the hosted Supabase project, so the Desktop checkout, Django server, and Expo development server do not need to be running after installation. The phone does need an internet connection.

The build includes the revised Search filters and MediFind splash screen. Customer sign-in, catalog, orders, prescription uploads, and notifications use the deployed Supabase functions.

## Current scope

The pharmacy, rider, and admin APIs have not all been migrated to Supabase yet. Those role-specific screens are not covered by this customer APK setup and may return an API migration message.

The Android app reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `frontend/.env` when it is built. Rebuild the APK after changing either value.
