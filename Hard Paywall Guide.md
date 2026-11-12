# Production Configuration Guide: Subscriptions

This guide outlines the exact steps required in App Store Connect, Google Play Console, and RevenueCat to support your new paywall requirements. 

> [!WARNING]
> **Important Note about Existing Subscribers:**
> Do **NOT** delete the old Weekly subscription product (`com.my.AJR.ajrplus.weekly`) from the App Store, Google Play, or RevenueCat. Existing subscribers need this product to remain active so their current subscriptions can continue to renew. We will simply remove it from the "Offering" so new users can't select it.

---

## 1. App Store Connect (iOS)

### A. Create the New Monthly Plan
1. Log in to **App Store Connect** and select your app.
2. In the left sidebar under Features, click **Subscriptions**.
3. Click into your existing **Subscription Group** (likely named "AJR+" or similar).
4. Click the **(+)** button next to Subscriptions to create a new one.
5. **Reference Name:** `AJR+ Monthly`
6. **Product ID:** `com.my.AJR.ajrplus.monthly` *(Make sure this exactly matches what is in your code)*.
7. Click **Create**.
8. Set the **Subscription Duration** to **1 Month**.
9. Set the **Subscription Prices**: Add a price of **$7.99 USD** (let Apple calculate the equivalents for other regions).
10. Add **App Store Localization** (Display Name: "AJR+ Monthly", Description: "Monthly access to AJR").
11. Add **Review Information** (a screenshot of the paywall).
12. Click **Save**.

### B. Update the Existing Annual Plan
1. Go back to your Subscription Group and click on your existing Annual subscription (`com.my.AJR.ajrplus.annually`).
2. **Update Price:** Scroll to Subscription Prices, click the **(+)** or edit button, and plan a price change to **$39.99 USD**. *(Note: Apple will ask if you want to preserve the price for existing subscribers. You can choose yes or no depending on your business model, but usually, companies preserve the price for existing users).*
3. **Add Introductory Offer (3-Day Trial):**
   - Scroll down to **Introductory Offers** and click **(+)**.
   - Select **All Territories**.
   - Choose **Free Trial**.
   - Set the duration to **3 Days**.
   - Click **Save**.

---

## 2. Google Play Console (Android)

### A. Create the New Monthly Plan
1. Log in to the **Google Play Console** and select your app.
2. In the left sidebar under Monetize -> Products, click **Subscriptions**.
3. Click **Create subscription**.
4. **Product ID:** `com.my.AJR.ajrplus.monthly`
5. **Name:** `AJR+ Monthly`
6. Add a description and click **Create**.
7. Scroll down to **Base plans and offers** and click **Add base plan**.
8. **Base plan ID:** `monthly-base`
9. **Type:** Auto-renewing
10. **Billing period:** Monthly
11. Set the price to **$7.99 USD**.
12. Click **Save** and then **Activate**.

### B. Update the Existing Annual Plan
1. Go back to the **Subscriptions** list and click your existing Annual subscription (`com.my.AJR.ajrplus.annually`).
2. **Update Price:** Look at your active base plan, edit it, and change the price to **$39.99 USD**.
3. **Add Free Trial Offer:**
   - Under your Annual base plan, click **Add offer**.
   - **Offer ID:** `annual-trial`
   - **Eligibility criteria:** New customer acquisition
   - Under **Phases**, add a phase.
   - **Type:** Free trial
   - **Duration:** 3 Days
   - Click **Save** and **Activate**.

---

## 3. RevenueCat Dashboard

Now you need to link these store products to RevenueCat and configure what the app actually sees.

### A. Add Products to RevenueCat
1. Log in to your **RevenueCat Dashboard** and select your project.
2. In the left sidebar, click **Products**.
3. Click **+ New**.
4. **Add the iOS Monthly Product:**
   - App: Select your iOS app.
   - Product identifier: `com.my.AJR.ajrplus.monthly`
5. Click **+ New** again.
6. **Add the Android Monthly Product:**
   - App: Select your Android app.
   - Product identifier: `com.my.AJR.ajrplus.monthly` (If using base plans, it might look like `com.my.AJR.ajrplus.monthly:monthly-base`, double check RevenueCat's Google Play setup documentation for exact syntax based on your setup).

### B. Map Products to Entitlements
1. In the left sidebar, click **Entitlements**.
2. Click your existing entitlement (likely named `ajr_plus`).
3. Under **Associated Products**, click **Attach**.
4. Select the new Monthly products you just added for both iOS and Android.
5. *(Ensure the existing Weekly and Annual products are still attached here).*

### C. Update the Offering (Crucial Step)
This is what controls the packages that show up on the paywall in the app.

1. In the left sidebar, click **Offerings**.
2. Click on your active offering (usually named `default`).
3. You will see a list of "Packages" (likely a Weekly package and an Annual package).
4. **Add the Monthly Package:**
   - Click **+ New Package**.
   - **Identifier:** Choose `Monthly` from the dropdown (or type `$rc_monthly`).
   - Click into the newly created Monthly package and **Attach** the Monthly products for iOS and Android.
5. **Remove the Weekly Package:**
   - Find the Weekly package in your offering list.
   - Click the three dots (options) next to it and select **Delete** (or detach its products). 
   - *Note: This only removes it from the paywall; existing users who already bought it will keep renewing because the product still exists in the stores and is still mapped to the Entitlement in step B.*
6. **Verify Annual Package:**
   - Ensure your Annual package is still there and attached to your `com.my.AJR.ajrplus.annually` products.

### Verification Checklist
When you open the app (or simulator) after making these RevenueCat changes:
- [ ] The app should pull the new prices ($7.99 and $39.99) automatically.
- [ ] Tapping the Monthly plan and purchasing should work.
- [ ] Tapping the Annual plan should show the Apple/Google native sheet displaying a "3-day free trial" before charging $39.99.
