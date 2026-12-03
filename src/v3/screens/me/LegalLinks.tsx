/**
 * The privacy policy and terms, as rows that open in the browser. Shown in
 * Settings and Help. The addresses come from branding (`account.privacyPolicyUrl`,
 * `account.termsUrl`), so a white-label build links to its own; they default to
 * Fleetbase's.
 */
import { Linking } from 'react-native';
import { getBuildBranding } from '../../branding/build-branding';
import { useTranslation } from '../../i18n/useTranslation';
import { Card, MenuRow } from './parts';

/** The legal links this build shows. */
export function legalLinks(): { privacyPolicyUrl: string; termsUrl: string | null } {
    const { privacyPolicyUrl, termsUrl } = getBuildBranding().branding.account;
    return { privacyPolicyUrl, termsUrl };
}

export function openLegalLink(url: string) {
    // Nothing useful to say if the phone has no browser; the row simply does nothing.
    void Linking.openURL(url).catch(() => undefined);
}

export function LegalLinks({ testID = 'legal-links' }: { testID?: string }) {
    const { t } = useTranslation();
    const { privacyPolicyUrl, termsUrl } = legalLinks();
    return (
        <Card flush testID={testID}>
            <MenuRow first icon="lock" label={t('legal.privacyPolicy')} onPress={() => openLegalLink(privacyPolicyUrl)} testID={`${testID}-privacy`} />
            {termsUrl ? <MenuRow icon="shield" label={t('legal.terms')} onPress={() => openLegalLink(termsUrl)} testID={`${testID}-terms`} /> : null}
        </Card>
    );
}

export default LegalLinks;
