// Spacing system for consistent layouts
// Based on 4px grid — scaled proportionally to screen width via wpx()
import { wpx } from '../utils/responsive';

export const spacing = {
    xxs: wpx(4),
    xs: wpx(8),
    sm: wpx(12),
    md: wpx(16),
    lg: wpx(24),
    xl: wpx(32),
    xxl: wpx(48),
    xxxl: wpx(64),
};

// Border radius — scaled proportionally to screen width
export const borderRadius = {
    sm: wpx(8),
    md: wpx(12),
    lg: wpx(16),
    xl: wpx(24),
    xxl: wpx(32),
    full: 9999,
};

// Shadow presets — unchanged (decorative, no layout impact)
export const shadows = {
    sm: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 2,
    },
    md: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
        elevation: 4,
    },
    lg: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
        elevation: 8,
    },
};

export default spacing;
