/**
 * Share live tracking. Idea B (s197): the link goes to the customer without the
 * driver doing anything, and Home shows a line for the next waypoint — watching
 * now, opened, or not opened — which opens the history with Send again and Copy
 * link. Idea A's shortcuts (s196) sit under it: Text, WhatsApp, Email and More,
 * each opening that app with the same ready message.
 *
 * Privacy (B's note 4): watching shows only for the current order and stops once
 * its waypoint is done; the driver never types the customer's number.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Linking, Platform, Share } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { formatClock } from '../format';
import { useTranslation } from '../i18n/useTranslation';
import { ShellButton, ShellIcon, ShellSheet, type ShellIconName } from '../appshell/parts';
import { copyText } from './clipboard';
import { useTrackingLink, type ShareChannel, type TrackingHistoryEntry, type TrackingLink } from './trackingLink';

type T = (key: string, options?: Record<string, unknown>) => string;

/** Not opened ten minutes after it went: the line turns amber. */
const NOT_OPENED_AFTER_MS = 10 * 60 * 1000;

export interface ShareTarget {
    orderId: string;
    /** The customer as the order names them; only the first name is shown. */
    customerName?: string;
    phone?: string;
    email?: string;
    /** "Harbour View Pharmacy · Waypoint 3", under the sheet's title. */
    where?: string;
    /** "6 min", "arriving 14:32": what the customer's page shows, when Home knows it. */
    away?: string;
    arriving?: string;
}

function firstName(name: string | undefined | null): string | undefined {
    const first = (name ?? '').trim().split(/\s+/)[0];
    return first || undefined;
}

function lastSent(link: TrackingLink): TrackingHistoryEntry | undefined {
    return link.history.find((entry) => entry.type === 'sent');
}

type Line = { tone: 'watching' | 'opened' | 'late' | 'sent' | 'none'; title: string; sub?: string };

function lineOf(link: TrackingLink | null, name: string, target: ShareTarget, t: T): Line {
    if (!link) return { tone: 'none', title: t('shareTracking.line.share'), sub: t('shareTracking.line.shareSub', { name }) };
    if (link.watching) {
        const sub = target.away && target.arriving ? t('shareTracking.line.seesYou', { away: target.away, time: target.arriving }) : target.arriving ? t('shareTracking.line.arriving', { time: target.arriving }) : t('shareTracking.line.lookingNow');
        return { tone: 'watching', title: t('shareTracking.line.watching', { name }), sub };
    }
    if (link.openedAt) return { tone: 'opened', title: t('shareTracking.line.opened', { name }), sub: t('shareTracking.line.lastLooked', { time: formatClock(link.lastViewedAt ?? link.openedAt) }) };
    const sent = lastSent(link);
    if (sent) {
        const late = Date.now() - Date.parse(sent.at) > NOT_OPENED_AFTER_MS;
        return late ? { tone: 'late', title: t('shareTracking.line.notOpened', { name }), sub: t('shareTracking.line.sentAt', { time: formatClock(sent.at) }) } : { tone: 'sent', title: t('shareTracking.line.sent'), sub: t('shareTracking.line.sentNotYet', { time: formatClock(sent.at) }) };
    }
    return { tone: 'none', title: t('shareTracking.line.share'), sub: t('shareTracking.line.shareSub', { name }) };
}

function Pulse() {
    const value = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        const loop = Animated.loop(Animated.sequence([Animated.timing(value, { toValue: 0.35, duration: 800, useNativeDriver: true }), Animated.timing(value, { toValue: 1, duration: 800, useNativeDriver: true })]));
        loop.start();
        return () => loop.stop();
    }, [value]);
    return (
        <Animated.View style={{ opacity: value }}>
            <YStack width={8} height={8} borderRadius={4} backgroundColor="$successText" />
        </Animated.View>
    );
}

function StatusCard({ line, onPress, testID }: { line: Line; onPress?: () => void; testID?: string }) {
    const look =
        line.tone === 'watching' || line.tone === 'opened'
            ? { fill: '$successFill', border: '$successBorder', head: '$successText', icon: 'successText' }
            : line.tone === 'late'
              ? { fill: '$warningFill', border: '$warningBorder', head: '$warningText', icon: 'warningText' }
              : { fill: '$surface', border: '$border', head: '$textPrimary', icon: 'primary' };
    return (
        <XStack alignItems="center" gap={12} paddingVertical={12} paddingHorizontal={14} borderRadius={18} backgroundColor={look.fill as never} borderWidth={1} borderColor={look.border as never} onPress={onPress} pressStyle={onPress ? { opacity: 0.85 } : undefined} accessibilityRole={onPress ? 'button' : undefined} testID={testID}>
            <YStack width={40} height={40} borderRadius={20} backgroundColor="$background" alignItems="center" justifyContent="center" flexShrink={0}>
                <ShellIcon name={line.tone === 'none' || line.tone === 'sent' ? 'share' : 'eye'} size={20} color={look.icon} strokeWidth={2.4} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={1}>
                <XStack alignItems="center" gap={6}>
                    {line.tone === 'watching' ? <Pulse /> : null}
                    <Body fontSize={16} lineHeight={21} fontWeight="800" color={look.head as never} numberOfLines={1} flexShrink={1}>
                        {line.title}
                    </Body>
                </XStack>
                {line.sub ? (
                    <Secondary fontSize={13} lineHeight={18} tabular numberOfLines={1}>
                        {line.sub}
                    </Secondary>
                ) : null}
            </YStack>
            {onPress ? <ShellIcon name="chevron" size={18} color="textMuted" strokeWidth={2.4} /> : null}
        </XStack>
    );
}

/** Home's line for the next waypoint (s197). Taps open the history. */
export function TrackingWatchLine({ target, testID = 'home-tracking' }: { target: ShareTarget; testID?: string }) {
    const { t } = useTranslation();
    const { link, failed } = useTrackingLink(target.orderId);
    const [open, setOpen] = useState(false);
    const name = firstName(target.customerName) ?? link?.customer.firstName ?? t('shareTracking.theCustomer');
    // An order without a tracking page (no number, an older server) shows nothing rather than a dead line.
    if (!link && failed) return null;
    if (!link) return null;
    return (
        <>
            <StatusCard line={lineOf(link, name, target, t)} onPress={() => setOpen(true)} testID={testID} />
            <ShareTrackingSheet visible={open} onClose={() => setOpen(false)} target={target} />
        </>
    );
}

function historyText(entry: TrackingHistoryEntry, link: TrackingLink, t: T): { text: string; right: string; dot: string } {
    const time = formatClock(entry.at);
    if (entry.type === 'opened') return { text: t('shareTracking.history.opened'), right: time, dot: '$successText' };
    if (entry.by === 'auto') return { text: t('shareTracking.history.auto'), right: `${time} · ${t('shareTracking.history.byItself')}`, dot: '$textMuted' };
    const said = (link.message.split(/[.!?]\s/)[0] ?? '').replace(/[.!?]$/, '');
    const key = entry.channel === 'sms' ? 'sms' : entry.channel === 'email' ? 'email' : entry.channel === 'whatsapp' ? 'whatsapp' : entry.channel === 'text' ? 'text' : 'share';
    return { text: t(`shareTracking.history.${key}`, { message: said }), right: time, dot: '$primary' };
}

function Shortcut({ icon, label, onPress, testID }: { icon: ShellIconName; label: string; onPress: () => void; testID?: string }) {
    return (
        <YStack flex={1} alignItems="center" gap={6} onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <YStack width={56} height={56} borderRadius={18} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center">
                <ShellIcon name={icon} size={22} color="textPrimary" strokeWidth={2.2} />
            </YStack>
            <Body fontSize={12} fontWeight="700" color="$textSecondary">
                {label}
            </Body>
        </YStack>
    );
}

/** The history, Send again and Copy link (B), and the four shortcuts (A). */
export function ShareTrackingSheet({ visible, onClose, target, testID = 'share-tracking' }: { visible: boolean; onClose: () => void; target: ShareTarget; testID?: string }) {
    const { t } = useTranslation();
    const { link, record } = useTrackingLink(target.orderId, visible);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    // Set with the tap: a second tap before the button shows its spinner cannot send it twice.
    const sending = useRef(false);
    const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
    const name = firstName(target.customerName) ?? link?.customer.firstName ?? t('shareTracking.theCustomer');
    const message = link?.message ?? '';
    const serverChannel: ShareChannel | undefined = link?.customer.canSms ? 'sms' : link?.customer.canEmail ? 'email' : undefined;
    const digits = (target.phone ?? '').replace(/[^\d+]/g, '');

    useEffect(() => {
        if (!visible) {
            setConfirming(false);
            setNotice(null);
        }
    }, [visible]);

    const line = useMemo(() => lineOf(link, name, target, t), [link, name, target, t]);

    const openApp = async (channel: ShareChannel, url: string, fallback?: string) => {
        try {
            await Linking.openURL(url);
        } catch {
            if (fallback) await Linking.openURL(fallback).catch(() => undefined);
            else return;
        }
        void record(channel);
    };

    const sendAgain = async () => {
        if (!serverChannel || sending.current) return;
        sending.current = true;
        setBusy(true);
        const result = await record(serverChannel).finally(() => {
            sending.current = false;
            setBusy(false);
        });
        setConfirming(false);
        setNotice(result.ok ? { tone: 'ok', text: t(serverChannel === 'sms' ? 'shareTracking.sentSms' : 'shareTracking.sentEmail', { name }) } : { tone: 'error', text: result.message || t('shareTracking.sendFailed') });
    };

    return (
        <ShellSheet visible={visible} onClose={onClose} dismissLabel={t('shareTracking.close')} testID={testID}>
            <YStack gap={2}>
                <Body fontSize={22} lineHeight={28} fontWeight="800" accessibilityRole="header">
                    {t('shareTracking.title')}
                </Body>
                {target.where ? (
                    <Secondary fontSize={14} numberOfLines={1}>
                        {[firstName(target.customerName) ? target.customerName : undefined, target.where].filter(Boolean).join(' · ')}
                    </Secondary>
                ) : null}
            </YStack>

            {link ? <StatusCard line={line} testID={`${testID}-status`} /> : null}

            {link && link.history.length ? (
                <YStack borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" paddingVertical={6} paddingHorizontal={14} testID={`${testID}-history`}>
                    {link.history.slice(0, 4).map((entry, index) => {
                        const row = historyText(entry, link, t);
                        return (
                            <XStack key={`${entry.at}-${index}`} minHeight={34} alignItems="center" gap={10} borderTopWidth={index ? 1 : 0} borderTopColor="$border">
                                <YStack width={10} height={10} borderRadius={5} backgroundColor={row.dot as never} />
                                <Body flex={1} fontSize={13} numberOfLines={1}>
                                    {row.text}
                                </Body>
                                <Secondary fontSize={13} tabular>
                                    {row.right}
                                </Secondary>
                            </XStack>
                        );
                    })}
                </YStack>
            ) : null}

            {confirming && link ? (
                <YStack gap={10} testID={`${testID}-confirm`}>
                    <YStack padding={12} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                        <Body fontSize={14} lineHeight={20}>
                            {message}
                        </Body>
                    </YStack>
                    <XStack gap={8}>
                        <ShellButton kind="secondary" label={t('shareTracking.cancel')} height={48} fontSize={15} onPress={() => setConfirming(false)} />
                        <ShellButton label={t(serverChannel === 'sms' ? 'shareTracking.sendText' : 'shareTracking.sendEmail', { name })} height={48} fontSize={15} busy={busy} onPress={() => void sendAgain()} testID={`${testID}-send`} />
                    </XStack>
                </YStack>
            ) : link ? (
                <XStack gap={8}>
                    {serverChannel ? <ShellButton kind="secondary" label={t('shareTracking.sendAgain')} height={48} fontSize={15} onPress={() => setConfirming(true)} testID={`${testID}-send-again`} /> : null}
                    <ShellButton
                        kind="secondary"
                        label={t('shareTracking.copyLink')}
                        height={48}
                        fontSize={15}
                        onPress={() => {
                            void copyText(link.url).then((ok) => setNotice(ok ? { tone: 'ok', text: t('shareTracking.copied') } : { tone: 'error', text: t('shareTracking.copyFailed') }));
                        }}
                        testID={`${testID}-copy`}
                    />
                </XStack>
            ) : null}

            {notice ? (
                <Secondary fontSize={13} lineHeight={18} color={notice.tone === 'ok' ? '$successText' : '$dangerText'} testID={`${testID}-notice`}>
                    {notice.text}
                </Secondary>
            ) : null}

            {link ? (
                <>
                    <XStack gap={8}>
                        {digits ? <Shortcut icon="text" label={t('shareTracking.text')} onPress={() => void openApp('text', `sms:${digits}${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(message)}`)} testID={`${testID}-text`} /> : null}
                        {digits ? (
                            <Shortcut
                                icon="whatsapp"
                                label={t('shareTracking.whatsapp')}
                                onPress={() => void openApp('whatsapp', `whatsapp://send?phone=${digits.replace('+', '')}&text=${encodeURIComponent(message)}`, `https://wa.me/${digits.replace('+', '')}?text=${encodeURIComponent(message)}`)}
                                testID={`${testID}-whatsapp`}
                            />
                        ) : null}
                        {target.email ? <Shortcut icon="mail" label={t('shareTracking.email')} onPress={() => void openApp('email', `mailto:${target.email}?subject=${encodeURIComponent(t('shareTracking.emailSubject'))}&body=${encodeURIComponent(message)}`)} testID={`${testID}-email`} /> : null}
                        <Shortcut
                            icon="share"
                            label={t('shareTracking.more')}
                            onPress={() =>
                                void Share.share({ message })
                                    .then((result) => {
                                        if (result.action === Share.sharedAction) void record('share');
                                    })
                                    .catch(() => undefined)
                            }
                            testID={`${testID}-more`}
                        />
                    </XStack>
                    {digits ? (
                        <Secondary fontSize={13} textAlign="center" tabular>
                            {t('shareTracking.textFills', { name, phone: target.phone })}
                        </Secondary>
                    ) : null}
                </>
            ) : (
                <Secondary fontSize={14}>{t('shareTracking.loading')}</Secondary>
            )}
        </ShellSheet>
    );
}

export default TrackingWatchLine;
