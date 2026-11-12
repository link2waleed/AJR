import { Dimensions, PixelRatio } from 'react-native';

// Reference device: iPhone 17 Pro
const REFERENCE_WIDTH = 393;
const REFERENCE_HEIGHT = 852;

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * Width Percentage — converts a percentage of the screen width to pixels.
 * wp(6.1) on iPhone 17 Pro (393pt) → 24
 * wp(6.1) on iPhone SE (375pt) → 22.9
 */
export const wp = (percentage) => {
    return PixelRatio.roundToNearestPixel((SCREEN_WIDTH * percentage) / 100);
};

/**
 * Height Percentage — converts a percentage of the screen height to pixels.
 * hp(3.76) on iPhone 17 Pro (852pt) → 32
 * hp(3.76) on iPhone SE (667pt) → 25.1
 */
export const hp = (percentage) => {
    return PixelRatio.roundToNearestPixel((SCREEN_HEIGHT * percentage) / 100);
};

/**
 * Font Scale — scales a font size proportionally to screen width.
 * Clamped between 0.85x and 1.15x to prevent extremes on very small or very large screens.
 * fs(16) on iPhone 17 Pro → 16
 * fs(16) on iPhone SE → ~15.2
 * fs(16) on Pro Max → ~17.5
 */
export const fs = (size) => {
    const scale = SCREEN_WIDTH / REFERENCE_WIDTH;
    const clampedScale = Math.min(Math.max(scale, 0.85), 1.15);
    return PixelRatio.roundToNearestPixel(size * clampedScale);
};

/**
 * Converts a fixed pixel value (designed for the reference device) to a width-percentage-based value.
 * Use this as a migration helper: wpx(24) on iPhone 17 Pro → 24, on iPhone SE → ~22.9
 */
export const wpx = (pixels) => {
    const percentage = (pixels / REFERENCE_WIDTH) * 100;
    return wp(percentage);
};

/**
 * Converts a fixed pixel value (designed for the reference device) to a height-percentage-based value.
 * Use this as a migration helper: hpx(32) on iPhone 17 Pro → 32, on iPhone SE → ~25.1
 */
export const hpx = (pixels) => {
    const percentage = (pixels / REFERENCE_HEIGHT) * 100;
    return hp(percentage);
};

export default { wp, hp, fs, wpx, hpx };
