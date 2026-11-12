// Stand-in for src/services/FirebaseService: an in-memory onboarding-info document.
export const account = { onboarding: null, saves: [] };
const FirebaseService = {
    getOnboardingInfo: async () => {
        if (!account.onboarding) throw new Error('Onboarding info not found');
        return JSON.parse(JSON.stringify(account.onboarding));
    },
    savePrayerCalculationSettings: async (settings) => {
        if (!account.onboarding) return false;
        account.onboarding.prayerCalculation = JSON.parse(JSON.stringify(settings));
        account.saves.push(account.onboarding.prayerCalculation);
        return true;
    },
    saveFCMToken: async () => {},
    // Used by WidgetService's background refresh
    getActivityProgress: async () => ({}),
    getLocalDateKey: () => new Date().toISOString().slice(0, 10),
    getPrayerCompletion: async () => ({}),
    getDailyReadingTime: async () => 0,
    getDhikrProgress: async () => ({}),
    getJournalStats: async () => ({ completedToday: false }),
    getUserCircles: async () => [],
    getCircleMemberRingAverages: async () => ({}),
};
export default FirebaseService;
