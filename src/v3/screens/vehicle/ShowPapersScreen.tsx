/**
 * Show to an officer — design round 3, Vehicle idea C.
 *
 * Full screen and bright: a white page whatever the app's theme, one paper at
 * a time, swiped between. Each page leads with what an officer asks for — what
 * the paper is, the vehicle's plate, its number, who issued it and when it
 * ends — in large type, and the paper itself under it.
 *
 * Works with no signal: the list and each paper's file were kept on the phone
 * when they were last read (`useVehiclePapers`). A photo is drawn here; a PDF
 * is drawn here on iOS and opened in the phone's own viewer on Android, whose
 * web view cannot draw one.
 */
import { useMemo, useRef, useState } from 'react';
import { FlatList, Image, Linking, Platform, useWindowDimensions, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { useVehicle } from '../../data/useVehicle';
import { useVehiclePapers, heldPaperFile, paperStanding, type VehiclePaper } from '../../data/useVehicleRecords';
import { fullDay } from './VehiclePapersScreen';
import { paperName, paperNumberLabel } from './words';

/* The page is always paper-white with black type: an officer reads it in sunlight, and a dark page reads as hiding something. */
const PAGE = '#FFFFFF';
const INK = '#0A0F17';
const QUIET = '#4B5563';

const webView = () => {
    try {
        const module = require('react-native-webview');
        return (module.WebView ?? module.default) as React.ComponentType<Record<string, unknown>>;
    } catch {
        return null;
    }
};

const fileViewer = () => {
    try {
        const module = require('react-native-file-viewer');
        return (module.default ?? module) as { open: (path: string, options?: Record<string, unknown>) => Promise<void> };
    } catch {
        return null;
    }
};

function isPdf(paper: VehiclePaper, held?: { contentType?: string | null; path: string }): boolean {
    const type = (held?.contentType ?? paper.file?.content_type ?? '').toLowerCase();
    return type.includes('pdf') || /\.pdf$/i.test(held?.path ?? paper.file?.original_filename ?? '');
}

function PaperPage({ paper, plate, width, t }: { paper: VehiclePaper; plate?: string; width: number; t: (key: string, options?: Record<string, unknown>) => string }) {
    const held = heldPaperFile(paper);
    const uri = held ? `file://${held.path}` : (paper.file?.url ?? undefined);
    const pdf = isPdf(paper, held);
    const standing = paperStanding(paper);
    const WebView = pdf && Platform.OS === 'ios' ? webView() : null;
    const name = paperName(paper, t);
    const ends = !paper.expires_at
        ? t('myVehicle.papers.noEnd')
        : standing === 'expired'
          ? t('myVehicle.papers.endedOn', { date: fullDay(paper.expires_at) })
          : standing === 'expiring'
            ? t('myVehicle.papers.endsOn', { date: fullDay(paper.expires_at) })
            : t('myVehicle.papers.validTo', { date: fullDay(paper.expires_at) });

    const openPdf = () => {
        if (held) {
            const viewer = fileViewer();
            if (viewer) {
                void viewer.open(held.path, { showOpenWithDialog: false }).catch(() => (paper.file?.url ? Linking.openURL(paper.file.url) : undefined));
                return;
            }
        }
        if (paper.file?.url) void Linking.openURL(paper.file.url).catch(() => undefined);
    };

    return (
        <YStack width={width} flex={1} paddingHorizontal={20} gap={14} testID={`show-paper-${paper.id}`}>
            <YStack gap={4}>
                <Body fontSize={26} lineHeight={31} fontWeight="800" color={INK}>
                    {name}
                </Body>
                {plate ? (
                    <Body fontFamily="$mono" fontSize={22} fontWeight="600" color={INK}>
                        {plate}
                    </Body>
                ) : null}
                {paper.number ? (
                    <Body fontSize={17} color={QUIET}>
                        {paperNumberLabel(paper, t)}{' '}
                        <Body fontFamily="$mono" fontSize={19} fontWeight="600" color={INK} selectable>
                            {paper.number}
                        </Body>
                    </Body>
                ) : null}
                {paper.issuer ? (
                    <Body fontSize={17} color={QUIET}>
                        {paper.issuer}
                    </Body>
                ) : null}
                <Body fontSize={19} fontWeight="800" color={standing === 'expired' ? '#B42318' : INK}>
                    {standing === 'expired' ? `■ ${ends}` : ends}
                </Body>
            </YStack>
            <YStack flex={1} borderRadius={12} borderWidth={1} borderColor="#D0D5DD" overflow="hidden" backgroundColor={PAGE}>
                {!uri ? (
                    <YStack flex={1} alignItems="center" justifyContent="center" padding={24}>
                        <Body fontSize={16} color={QUIET} center>
                            {t('myVehicle.papers.noFile')}
                        </Body>
                    </YStack>
                ) : pdf && WebView ? (
                    <WebView source={{ uri }} originWhitelist={['*']} allowFileAccess allowingReadAccessToURL={held ? `file://${held.path.replace(/\/[^/]+$/, '')}` : undefined} style={{ flex: 1, backgroundColor: PAGE }} />
                ) : pdf ? (
                    <YStack flex={1} alignItems="center" justifyContent="center" padding={24} gap={12}>
                        <XStack height={52} paddingHorizontal={20} borderRadius={16} alignItems="center" backgroundColor={INK} onPress={openPdf} pressStyle={{ opacity: 0.8 }} accessibilityRole="button" testID={`show-paper-open-${paper.id}`}>
                            <Body fontSize={17} fontWeight="800" color={PAGE}>
                                {t('myVehicle.papers.openDocument')}
                            </Body>
                        </XStack>
                    </YStack>
                ) : (
                    <Image source={{ uri }} style={{ flex: 1, width: '100%' }} resizeMode="contain" accessibilityLabel={name} accessibilityIgnoresInvertColors />
                )}
            </YStack>
        </YStack>
    );
}

export function ShowPapersScreen({ vehicleId, startAt, onClose }: { vehicleId?: string; startAt?: string; onClose?: () => void }) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { vehicle } = useVehicle(vehicleId);
    // `heldVersion` moves when a paper's file has been kept, so its page redraws from the phone's copy.
    const { papers, heldVersion } = useVehiclePapers(vehicleId);
    const initial = Math.max(0, papers.findIndex((paper) => paper.id === startAt));
    const [index, setIndex] = useState(initial);
    const plate = vehicle?.plate_number ?? undefined;

    const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
        const first = viewableItems[0];
        if (first?.index != null) setIndex(first.index);
    }).current;
    const viewability = useMemo(() => ({ itemVisiblePercentThreshold: 60 }), []);

    return (
        <YStack flex={1} backgroundColor={PAGE} paddingTop={Math.max(insets.top, 12)} paddingBottom={Math.max(insets.bottom, 16)} testID="show-papers">
            <XStack alignItems="center" justifyContent="space-between" paddingHorizontal={16} paddingBottom={12}>
                <Body fontSize={15} fontWeight="800" color={QUIET} tabular>
                    {papers.length ? t('myVehicle.papers.pageOf', { index: index + 1, count: papers.length }) : ''}
                </Body>
                <XStack height={44} paddingHorizontal={16} borderRadius={22} alignItems="center" backgroundColor="#F2F4F7" onPress={onClose} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('common.close')} testID="show-papers-close">
                    <Body fontSize={15} fontWeight="800" color={INK}>
                        {t('common.close')}
                    </Body>
                </XStack>
            </XStack>
            {papers.length ? (
                <FlatList
                    data={papers}
                    extraData={heldVersion}
                    keyExtractor={(paper) => paper.id}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    initialScrollIndex={initial}
                    getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
                    onViewableItemsChanged={onViewable}
                    viewabilityConfig={viewability}
                    renderItem={({ item }) => <PaperPage paper={item} plate={plate} width={width} t={t} />}
                    style={{ flex: 1 }}
                />
            ) : (
                <YStack flex={1} alignItems="center" justifyContent="center" padding={24}>
                    <Body fontSize={17} color={QUIET} center>
                        {t('myVehicle.papers.emptyTitle')}
                    </Body>
                </YStack>
            )}
            {papers.length > 1 ? (
                <XStack justifyContent="center" gap={8} paddingTop={12} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {papers.map((paper, i) => (
                        <YStack key={paper.id} width={i === index ? 22 : 8} height={8} borderRadius={4} backgroundColor={i === index ? INK : '#D0D5DD'} />
                    ))}
                </XStack>
            ) : null}
        </YStack>
    );
}

export default ShowPapersScreen;
