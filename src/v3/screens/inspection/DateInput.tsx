/**
 * A date (or a date and a time) on the checklist: "Extinguisher expiry".
 *
 * On the phone it is picked, not typed: @react-native-community/datetimepicker
 * is already linked (Podfile.lock carries RNDateTimePicker). On iOS the picker
 * opens under the field, a calendar for a date and a spinner for a date and a
 * time, and every turn of it is kept as it is made; Done closes it. On Android
 * the system's own dialogs open, the date and then, for a date and a time, the
 * time.
 *
 * Where there is no picker (the browser build, or a binary without the
 * module) it is typed on the number pad instead, the dashes put in as the
 * digits go: YYYY-MM-DD, or YYYY-MM-DD HH:MM. A date that cannot be (a 13th
 * month, the 31st of April) is said so under the field, and not kept.
 *
 * The value is the same either way: `YYYY-MM-DD`, or `YYYY-MM-DD HH:MM`, local.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { Platform, View } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { useResolvedScheme } from '../../settings/useSettings';
import { isDarkScheme } from '../../theme/themes';
import { InlineInput, InspectIcon, useInk } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;
type Value = string | number | boolean | null | undefined;

/** Typed answers are kept this long after the last key, as well as when the field is left. */
const TYPING_COMMIT_MS = 600;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** The value for a date: `YYYY-MM-DD`, or `YYYY-MM-DD HH:MM`, in local time. */
export function formatPicked(date: Date, withTime: boolean): string {
    const day = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    return withTime ? `${day} ${pad2(date.getHours())}:${pad2(date.getMinutes())}` : day;
}

/** Is this a day the calendar has, and (when given) a time the clock has? */
function realParts(y: number, m: number, d: number, h = 0, min = 0): boolean {
    if (m < 1 || m > 12 || d < 1 || h > 23 || min > 59 || y < 1000) return false;
    const probe = new Date(y, m - 1, d, h, min);
    return probe.getFullYear() === y && probe.getMonth() === m - 1 && probe.getDate() === d;
}

/** A held value back to a date, or nothing when it is not one. */
export function parsePicked(value: Value): Date | null {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(value.trim());
    if (!match) return null;
    const [y, m, d, h, min] = match.slice(1).map((part) => (part == null ? 0 : Number(part)));
    return realParts(y, m, d, h, min) ? new Date(y, m - 1, d, h, min) : null;
}

/** The digits typed, with the dashes (and the space and colon) put in as they go. */
export function maskDate(text: string, withTime: boolean): string {
    const digits = text.replace(/\D/g, '').slice(0, withTime ? 12 : 8);
    let out = digits.slice(0, 4);
    if (digits.length > 4) out += `-${digits.slice(4, 6)}`;
    if (digits.length > 6) out += `-${digits.slice(6, 8)}`;
    if (withTime && digits.length > 8) out += ` ${digits.slice(8, 10)}`;
    if (withTime && digits.length > 10) out += `:${digits.slice(10, 12)}`;
    return out;
}

/** What the masked text is: nothing yet, still being typed, a real date, or one that cannot be. */
export function checkMasked(text: string, withTime: boolean): 'empty' | 'partial' | 'valid' | 'impossible' {
    const digits = text.replace(/\D/g, '');
    if (!digits.length) return 'empty';
    if (digits.length < (withTime ? 12 : 8)) return 'partial';
    return parsePicked(text) ? 'valid' : 'impossible';
}

/* -- The picker, loaded when it is first asked for. ---------------------------------- */

type PickerModule = {
    default: ComponentType<Record<string, unknown>>;
    DateTimePickerAndroid?: { open: (options: Record<string, unknown>) => void };
};

let pickerModule: PickerModule | null | undefined;
function loadPicker(): PickerModule | null {
    if (pickerModule !== undefined) return pickerModule;
    if (Platform.OS === 'web') {
        pickerModule = null;
        return null;
    }
    try {
        pickerModule = require('@react-native-community/datetimepicker') as PickerModule;
    } catch {
        pickerModule = null;
    }
    return pickerModule;
}

/* -- The field. ------------------------------------------------------------------------ */

export function DateInput({ value, withTime, onCommit, label, t, testID }: { value: Value; withTime: boolean; onCommit: (v: string | null) => void; label: string; t: T; testID?: string }) {
    const [typed, setTyped] = useState(() => Platform.OS === 'web');
    if (typed) return <TypedDate value={value} withTime={withTime} onCommit={onCommit} label={label} t={t} testID={testID} />;
    return <PickedDate value={value} withTime={withTime} onCommit={onCommit} label={label} t={t} testID={testID} onNoPicker={() => setTyped(true)} />;
}

function PickedDate({ value, withTime, onCommit, label, t, testID, onNoPicker }: { value: Value; withTime: boolean; onCommit: (v: string | null) => void; label: string; t: T; testID?: string; onNoPicker: () => void }) {
    const ink = useInk();
    const dark = isDarkScheme(useResolvedScheme());
    const held = parsePicked(value);
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState<Date>(() => held ?? new Date());
    const shownText = typeof value === 'string' && value ? value : '';

    const openPicker = useCallback(() => {
        const mod = loadPicker();
        if (!mod) {
            onNoPicker();
            return;
        }
        const start = parsePicked(value) ?? new Date();
        if (Platform.OS === 'android') {
            const android = mod.DateTimePickerAndroid;
            if (!android) {
                onNoPicker();
                return;
            }
            android.open({
                value: start,
                mode: 'date',
                onChange: (event: { type?: string }, date?: Date) => {
                    if (event?.type !== 'set' || !date) return;
                    if (!withTime) {
                        onCommit(formatPicked(date, false));
                        return;
                    }
                    android.open({
                        value: new Date(date.getFullYear(), date.getMonth(), date.getDate(), start.getHours(), start.getMinutes()),
                        mode: 'time',
                        is24Hour: true,
                        onChange: (timeEvent: { type?: string }, time?: Date) => {
                            if (timeEvent?.type !== 'set' || !time) return;
                            onCommit(formatPicked(new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.getHours(), time.getMinutes()), true));
                        },
                    });
                },
            });
            return;
        }
        setShown(start);
        setOpen((now) => !now);
    }, [value, withTime, onCommit, onNoPicker]);

    const Picker = open ? loadPicker()?.default : undefined;

    return (
        <YStack gap={8}>
            <XStack
                alignItems="center"
                gap={10}
                height={52}
                paddingHorizontal={16}
                borderRadius={16}
                borderWidth={open ? 1.5 : 1}
                borderColor={open ? '$primary' : '$border'}
                backgroundColor="$surface"
                onPress={openPicker}
                pressStyle={{ opacity: 0.75 }}
                accessibilityRole="button"
                accessibilityLabel={shownText ? `${label}: ${shownText}` : label}
                accessibilityHint={t(withTime ? 'inspection.field.pickDateTime' : 'inspection.field.pickDate')}
                testID={testID}
            >
                <Body flex={1} fontFamily="$mono" fontWeight="600" fontSize={16} lineHeight={21} tabular color={shownText ? '$textPrimary' : '$textMuted'} numberOfLines={1}>
                    {shownText || t(withTime ? 'inspection.field.dateTimePlaceholder' : 'inspection.field.datePlaceholder')}
                </Body>
                <InspectIcon name={withTime ? 'clock' : 'calendar'} size={20} strokeWidth={2.2} color={ink('textSecondary')} />
            </XStack>

            {open && Picker ? (
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" paddingVertical={4} testID={testID ? `${testID}-picker` : undefined}>
                    <View style={{ alignItems: 'center' }}>
                        <Picker
                            value={shown}
                            mode={withTime ? 'datetime' : 'date'}
                            display={withTime ? 'spinner' : 'inline'}
                            themeVariant={dark ? 'dark' : 'light'}
                            accentColor={ink('primary')}
                            textColor={ink('textPrimary')}
                            onChange={(_event: unknown, date?: Date) => {
                                if (!date) return;
                                setShown(date);
                                onCommit(formatPicked(date, withTime));
                            }}
                        />
                    </View>
                    <XStack justifyContent="flex-end" gap={8} paddingHorizontal={10} paddingBottom={6}>
                        {shownText ? (
                            <Body
                                fontSize={15}
                                lineHeight={20}
                                fontWeight="700"
                                tone="secondary"
                                paddingVertical={10}
                                paddingHorizontal={10}
                                onPress={() => {
                                    onCommit(null);
                                    setOpen(false);
                                }}
                                accessibilityRole="button"
                                testID={testID ? `${testID}-clear` : undefined}
                            >
                                {t('inspection.field.clear')}
                            </Body>
                        ) : null}
                        <Body
                            fontSize={15}
                            lineHeight={20}
                            fontWeight="800"
                            tone="brand"
                            paddingVertical={10}
                            paddingHorizontal={10}
                            onPress={() => {
                                // The day shown is the answer, even when the driver did not have to turn it.
                                onCommit(formatPicked(shown, withTime));
                                setOpen(false);
                            }}
                            accessibilityRole="button"
                            testID={testID ? `${testID}-done` : undefined}
                        >
                            {t('inspection.field.done')}
                        </Body>
                    </XStack>
                </YStack>
            ) : null}

            {!open && shownText && Platform.OS === 'android' ? (
                <XStack justifyContent="flex-end">
                    <Body fontSize={13} lineHeight={17} fontWeight="800" tone="brand" paddingVertical={6} onPress={() => onCommit(null)} accessibilityRole="button" testID={testID ? `${testID}-clear` : undefined}>
                        {t('inspection.field.clear')}
                    </Body>
                </XStack>
            ) : null}
        </YStack>
    );
}

/** The number pad, with the dashes put in: where there is no picker. */
function TypedDate({ value, withTime, onCommit, label, t, testID }: { value: Value; withTime: boolean; onCommit: (v: string | null) => void; label: string; t: T; testID?: string }) {
    const [text, setText] = useState(() => (typeof value === 'string' ? maskDate(value, withTime) : ''));
    const [left, setLeft] = useState(false);
    const state = checkMasked(text, withTime);
    const latest = useRef({ text, state, value, onCommit });
    latest.current = { text, state, value, onCommit };

    const commit = useCallback(() => {
        const { text: now, state: is, value: kept, onCommit: save } = latest.current;
        if (is === 'empty') {
            if (kept != null && kept !== '') save(null);
            return;
        }
        if (is === 'valid' && now !== kept) save(now);
    }, []);

    useEffect(() => {
        const timer = setTimeout(commit, TYPING_COMMIT_MS);
        return () => clearTimeout(timer);
    }, [text, commit]);

    // Said once the date is whole and cannot be; a date half typed is only told off once the field is left.
    const error = state === 'impossible' ? t('inspection.field.impossibleDate') : state === 'partial' && left ? t(withTime ? 'inspection.field.invalidDateTime' : 'inspection.field.invalidDate') : undefined;

    return (
        <YStack gap={6}>
            <InlineInput
                value={text}
                onChangeText={(next) => {
                    setLeft(false);
                    setText(maskDate(next, withTime));
                }}
                onBlur={() => {
                    setLeft(true);
                    commit();
                }}
                onSubmitEditing={commit}
                keyboardType="number-pad"
                returnKeyType="done"
                maxLength={withTime ? 16 : 10}
                mono
                height={52}
                placeholder={t(withTime ? 'inspection.field.dateTimePlaceholder' : 'inspection.field.datePlaceholder')}
                invalid={Boolean(error)}
                accessibilityLabel={label}
                testID={testID}
            />
            {error ? (
                <Body fontSize={13} lineHeight={18} tone="danger" testID={testID ? `${testID}-error` : undefined}>
                    {error}
                </Body>
            ) : null}
        </YStack>
    );
}

export default DateInput;
