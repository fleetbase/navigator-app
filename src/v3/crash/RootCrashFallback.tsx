/**
 * The last line: a crash above the Tamagui provider (or inside it) cannot use
 * any of the app's components or tokens, so this is plain React Native with the
 * Waypoint palette written out. Same copy as CrashScreen.
 */
import React from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';

import { t } from '../i18n';
import { useAppRestart } from './AppRestart';
import type { CrashFallbackProps } from './CrashBoundary';

const palette = {
    // src/v3/theme/palette.ts, light and dark, copied so nothing here can be what broke.
    light: { background: '#F4F6F9', text: '#101828', secondary: '#46536A', primary: '#2E63D9', onPrimary: '#FFFFFF' },
    dark: { background: '#0B1017', text: '#F2F5F9', secondary: '#A8B3C4', primary: '#3D7BFA', onPrimary: '#FFFFFF' },
};

export function RootCrashFallback(_props: CrashFallbackProps) {
    const colors = palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
    // Remounts everything, this boundary included, so there is no separate "Try again" here.
    const restart = useAppRestart();
    // A crash here may come from i18n itself; fall back to English rather than crash again.
    const say = (key: string, fallback: string) => {
        try {
            const value = t(key);
            return value && !value.startsWith('[missing') ? value : fallback;
        } catch {
            return fallback;
        }
    };
    return (
        <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: 16, paddingVertical: 64, justifyContent: 'center', gap: 24 }} testID="root-crash-screen">
            <View style={{ gap: 8 }}>
                <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>{say('crash.title', 'Something went wrong on this screen')}</Text>
                <Text style={{ color: colors.secondary, fontSize: 15, lineHeight: 22 }}>
                    {say('crash.body', 'Nothing you did is lost. Work saved on this phone is kept and will be sent as soon as there is signal.')}
                </Text>
            </View>
            <View style={{ gap: 12 }}>
                <Pressable
                    accessibilityRole="button"
                    onPress={restart}
                    style={({ pressed }) => ({ minHeight: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}
                    testID="root-crash-restart"
                >
                    <Text style={{ color: colors.onPrimary, fontSize: 16, fontWeight: '700' }}>{say('crash.restart', 'Restart the app')}</Text>
                </Pressable>
            </View>
        </View>
    );
}

export default RootCrashFallback;
