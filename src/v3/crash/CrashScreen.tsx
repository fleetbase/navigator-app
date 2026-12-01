/**
 * What a driver sees when a screen crashes: calm, in the app's own look, and
 * clear that nothing they did is lost. Rendered inside the Tamagui and theme
 * providers (src/v3/App.tsx), outside everything that talks to the server.
 *
 * Copy is read with the plain `t` (not the hook): the settings store the hook
 * subscribes to may be what broke.
 */
import { YStack } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Heading, Secondary } from '../ui/Text';
import { Button } from '../ui/Button';
import { space } from '../theme/tokens';
import { t } from '../i18n';
import { useAppRestart } from './AppRestart';
import type { CrashFallbackProps } from './CrashBoundary';

export function CrashScreen({ reset }: CrashFallbackProps) {
    const insets = useSafeAreaInsets();
    const restart = useAppRestart();
    return (
        <YStack
            flex={1}
            backgroundColor="$background"
            paddingHorizontal={space[4]}
            paddingTop={insets.top + space[4]}
            paddingBottom={insets.bottom + space[4]}
            justifyContent="center"
            gap={space[5]}
            testID="crash-screen"
        >
            <YStack gap={space[2]}>
                <Heading fontSize={22}>{t('crash.title')}</Heading>
                <Secondary>{t('crash.body')}</Secondary>
            </YStack>
            <YStack gap={space[3]}>
                <Button variant="primary" fullWidth onPress={reset} testID="crash-try-again">
                    {t('crash.tryAgain')}
                </Button>
                <Button variant="ghost" fullWidth onPress={restart} testID="crash-restart">
                    {t('crash.restart')}
                </Button>
            </YStack>
        </YStack>
    );
}

export default CrashScreen;
