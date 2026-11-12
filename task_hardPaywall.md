# Paywall Redesign & Hard Paywall — Task Tracker

## Component 1: Subscription Context & RevenueCat Service
- [x] Update `RevenueCatService.js` — add monthly product ID
- [x] Update `SubscriptionContext.js` — add `purchaseMonthly` method

## Component 2: Paywall UI Redesign
- [x] Rewrite `SubscriptionScreen.js` — complete UI overhaul

## Component 3: Hard Paywall Enforcement
- [x] Update `SplashScreen.js` — subscription check before MainApp

## Component 4: Circle Logic Updates
- [x] Update `FirebaseService.js` — remove circle limit, set 15 member cap
- [x] Update `MyCircleScreen.js` — remove pro check for creation
- [x] Update `CircleDetailScreen.js` — member cap → 15
- [x] Update `CreateCircleStep2Screen.js` — member limit → 15
- [x] Update `MyCircleSetupScreen.js` — remove pro limit check

## Component 5: Remove "Premium" Language
- [x] Update `ProfileScreen.js` — remove "premium" wording
- [x] Update `RedeemCodeScreen.js` — remove "premium" wording

## Verification
- [x] Code implementation completed
- [ ] Manual verification via running app (User)
