/** The bell on Home's top bar, beside the online / offline chip, with the unread count (s175, s178 C). */
import { useTranslation } from '../../i18n/useTranslation';
import { useNotificationsUnread } from '../../data/notifications';
import { useChipSkin } from '../home/parts';
import { NotificationBell } from './parts';

export function HomeBell({ dark, onPress }: { dark?: boolean; onPress: () => void }) {
    const { t } = useTranslation();
    const count = useNotificationsUnread();
    const skin = useChipSkin(dark);
    return <NotificationBell count={count} onPress={onPress} skin={skin} t={t} />;
}

export default HomeBell;
