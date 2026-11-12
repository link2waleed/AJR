import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, typography } from '../theme';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const MyHubScreen = () => {
    return (
        <View style={styles.container}>
            <Text style={styles.text}>My Hub</Text>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.primary.light,
        alignItems: 'center',
        justifyContent: 'center',
    },
    text: {
        fontSize: rfs(24),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
});

export default MyHubScreen;
