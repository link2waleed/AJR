/**
 * SubscriptionContext.js
 * 
 * React context for managing AJR+ subscription state.
 * Wraps the RevenueCatService and provides reactive state to all components.
 * 
 * Usage:
 *   const { isProUser, offerings, purchaseWeekly, purchaseYearly } = useSubscription();
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Platform, AppState } from 'react-native';
import auth from '@react-native-firebase/auth';
import RevenueCatService, { ENTITLEMENT_ID } from '../services/RevenueCatService';
import FirebaseService from '../services/FirebaseService';
import { isGrandfatheredUser } from '../services/subscriptionAccess';
import FreeAccess, { isFreeAccessOn } from '../services/freeAccess';

// ── Context & Hook ──────────────────────────────────────────────────────────

const SubscriptionContext = createContext({
    isProUser: false,        // paid subscription (RevenueCat)
    isGrandfathered: false,  // account predates the paywall — free full access
    isFreeAccess: false,     // free for everyone right now (remote config, e.g. Ramadan)
    freeAccessOnly: false,   // has access only because of isFreeAccess (no subscription, not grandfathered)
    freeAccessUntil: null,   // last free day "YYYY-MM-DD", or null (no end date / not free)
    hasPremiumAccess: false, // isProUser || isGrandfathered || isFreeAccess: use this for "has full access" UI
    offerings: null,
    customerInfo: null,
    loading: true,
    purchasing: false,
    purchaseWeekly: async () => { },
    purchaseMonthly: async () => { },
    purchaseYearly: async () => { },
    restorePurchases: async () => { },
    refreshStatus: async () => { },
    devBypass: () => { },
});

export const useSubscription = () => {
    const ctx = useContext(SubscriptionContext);
    if (!ctx) {
        throw new Error('useSubscription must be used within a SubscriptionProvider');
    }
    return ctx;
};

// ── Provider Component ──────────────────────────────────────────────────────

export const SubscriptionProvider = ({ children }) => {
    const [isProUser, setIsProUser] = useState(false);
    const [isGrandfathered, setIsGrandfathered] = useState(() => isGrandfatheredUser(auth().currentUser));
    const [offerings, setOfferings] = useState(null);
    const [customerInfo, setCustomerInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [purchasing, setPurchasing] = useState(false);
    const [freeAccessWindow, setFreeAccessWindow] = useState(() => FreeAccess.get());
    const [, setForegroundAt] = useState(0); // re-check the free-access dates on return to the app
    const initRef = useRef(false);

    // Free access for everyone (remote config): follow changes and the date
    useEffect(() => {
        const unsubscribe = FreeAccess.subscribe(setFreeAccessWindow);
        FreeAccess.ready().then(() => setFreeAccessWindow(FreeAccess.get())).catch(() => { });
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') setForegroundAt(Date.now());
        });
        return () => { unsubscribe(); sub?.remove?.(); };
    }, []);

    /**
     * Check entitlement from customer info object
     */
    const checkEntitlement = useCallback((info) => {
        if (!info?.entitlements?.active) return false;
        return ENTITLEMENT_ID in info.entitlements.active;
    }, []);

    /**
     * Handle customer info updates (from purchases, restores, or listener)
     */
    const handleCustomerInfoUpdate = useCallback((info) => {
        setCustomerInfo(info);
        const isPro = checkEntitlement(info);
        setIsProUser(isPro);

        // Sync to backend for data validation
        FirebaseService.updateUserSubscriptionStatus(isPro);

        console.log('[Subscription] Customer info updated, AJR+ active:', isPro);
    }, [checkEntitlement]);

    /**
     * Initialize RevenueCat and load initial state
     */
    const initializeRevenueCat = useCallback(async () => {
        if (initRef.current) return;
        initRef.current = true;

        try {
            // 1. Initialize SDK
            await RevenueCatService.initialize();

            // 2. If user is logged in with Firebase, identify them
            const currentUser = auth().currentUser;
            if (currentUser) {
                try {
                    await RevenueCatService.identifyUser(currentUser.uid);
                } catch (identifyError) {
                    console.warn('[Subscription] Could not identify user, continuing as anonymous:', identifyError.message);
                }
            }

            // 3. Get customer info
            const info = await RevenueCatService.getCustomerInfo();
            handleCustomerInfoUpdate(info);

            // 4. Get offerings
            const currentOffering = await RevenueCatService.getOfferings();
            setOfferings(currentOffering);

            // 5. Listen for future changes
            RevenueCatService.addCustomerInfoListener(handleCustomerInfoUpdate);

            console.log('[Subscription] Initialization complete');
        } catch (error) {
            console.error('[Subscription] Initialization error:', error.message);
        } finally {
            setLoading(false);
        }
    }, [handleCustomerInfoUpdate]);

    // Initialize on mount
    useEffect(() => {
        initializeRevenueCat();
    }, [initializeRevenueCat]);

    // Listen for auth state changes to link RevenueCat user
    useEffect(() => {
        const unsubscribe = auth().onAuthStateChanged(async (user) => {
            setIsGrandfathered(isGrandfatheredUser(user));
            if (!initRef.current) return; // Wait for RC init

            try {
                if (user) {
                    await RevenueCatService.identifyUser(user.uid);
                    const info = await RevenueCatService.getCustomerInfo();
                    handleCustomerInfoUpdate(info);
                } else {
                    const isAnon = await RevenueCatService.isAnonymous();
                    if (!isAnon) {
                        try {
                            await RevenueCatService.logOut();
                        } catch (e) {
                            // ignore logout errors
                        }
                    }
                    setIsProUser(false);
                    setCustomerInfo(null);
                }
            } catch (error) {
                console.warn('[Subscription] Auth state change handler error:', error.message);
            }
        });

        return unsubscribe;
    }, [handleCustomerInfoUpdate]);

    /**
     * Find a package by identifier from current offerings
     */
    const findPackage = useCallback((packageType) => {
        if (!offerings?.availablePackages) return null;
        return offerings.availablePackages.find(p => p.packageType === packageType) || null;
    }, [offerings]);

    /**
     * Purchase the Weekly plan
     */
    const purchaseWeekly = useCallback(async () => {
        const weeklyPkg = offerings?.availablePackages?.find(
            p => p.packageType === 'WEEKLY' || p.identifier === '$rc_weekly'
        );

        if (!weeklyPkg) {
            Alert.alert('Error', 'Weekly plan is not available right now. Please try again later.');
            return false;
        }

        setPurchasing(true);
        try {
            const info = await RevenueCatService.purchasePackage(weeklyPkg);
            if (info) {
                handleCustomerInfoUpdate(info);
                return true;
            }
            return false; // Cancelled
        } catch (error) {
            Alert.alert('Purchase Failed', error.message || 'Something went wrong. Please try again.');
            return false;
        } finally {
            setPurchasing(false);
        }
    }, [offerings, handleCustomerInfoUpdate]);

    /**
     * Purchase the Monthly plan
     */
    const purchaseMonthly = useCallback(async () => {
        const monthlyPkg = offerings?.availablePackages?.find(
            p => p.packageType === 'MONTHLY' || p.identifier === '$rc_monthly'
        );

        if (!monthlyPkg) {
            Alert.alert('Error', 'Monthly plan is not available right now. Please try again later.');
            return false;
        }

        setPurchasing(true);
        try {
            const info = await RevenueCatService.purchasePackage(monthlyPkg);
            if (info) {
                handleCustomerInfoUpdate(info);
                return true;
            }
            return false; // Cancelled
        } catch (error) {
            Alert.alert('Purchase Failed', error.message || 'Something went wrong. Please try again.');
            return false;
        } finally {
            setPurchasing(false);
        }
    }, [offerings, handleCustomerInfoUpdate]);

    /**
     * Purchase the Yearly plan
     */
    const purchaseYearly = useCallback(async () => {
        const yearlyPkg = offerings?.availablePackages?.find(
            p => p.packageType === 'ANNUAL' || p.identifier === '$rc_annual'
        );

        if (!yearlyPkg) {
            Alert.alert('Error', 'Yearly plan is not available right now. Please try again later.');
            return false;
        }

        setPurchasing(true);
        try {
            const info = await RevenueCatService.purchasePackage(yearlyPkg);
            if (info) {
                handleCustomerInfoUpdate(info);
                return true;
            }
            return false; // Cancelled
        } catch (error) {
            Alert.alert('Purchase Failed', error.message || 'Something went wrong. Please try again.');
            return false;
        } finally {
            setPurchasing(false);
        }
    }, [offerings, handleCustomerInfoUpdate]);

    /**
     * Restore previous purchases
     */
    const restorePurchases = useCallback(async () => {
        setPurchasing(true);
        try {
            const info = await RevenueCatService.restorePurchases();
            handleCustomerInfoUpdate(info);

            const isPro = checkEntitlement(info);
            if (isPro) {
                Alert.alert('Restored!', 'Your AJR+ subscription has been restored successfully.');
            } else {
                Alert.alert('No Subscription Found', 'We couldn\'t find any active subscriptions to restore.');
            }
            return isPro;
        } catch (error) {
            Alert.alert('Restore Failed', error.message || 'Could not restore purchases. Please try again.');
            return false;
        } finally {
            setPurchasing(false);
        }
    }, [handleCustomerInfoUpdate, checkEntitlement]);

    /**
     * Manually refresh subscription status
     */
    const refreshStatus = useCallback(async () => {
        try {
            const info = await RevenueCatService.getCustomerInfo();
            handleCustomerInfoUpdate(info);
        } catch (error) {
            console.error('[Subscription] Refresh error:', error.message);
        }
    }, [handleCustomerInfoUpdate]);

    /**
     * Developer Override for Emulators
     */
    const devBypass = useCallback(() => {
        if (__DEV__) {
            setIsProUser(true);
            FirebaseService.updateUserSubscriptionStatus(true);
            console.log('[Subscription] Developer bypass activated.');
        }
    }, []);

    const isFreeAccess = isFreeAccessOn(freeAccessWindow);

    const value = {
        isProUser,
        isGrandfathered,
        isFreeAccess,
        freeAccessOnly: isFreeAccess && !isProUser && !isGrandfathered,
        freeAccessUntil: isFreeAccess ? freeAccessWindow?.until ?? null : null,
        hasPremiumAccess: isProUser || isGrandfathered || isFreeAccess,
        offerings,
        customerInfo,
        loading,
        purchasing,
        purchaseWeekly,
        purchaseMonthly,
        purchaseYearly,
        restorePurchases,
        refreshStatus,
        devBypass,
    };

    return (
        <SubscriptionContext.Provider value={value}>
            {children}
        </SubscriptionContext.Provider>
    );
};

export default SubscriptionContext;
