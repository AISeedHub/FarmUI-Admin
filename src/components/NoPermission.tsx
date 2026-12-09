import { ShieldOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// Shown in place of a screen the signed-in user's role does not open.
export default function NoPermission() {
    const { t } = useTranslation();
    return (
        <div className="no-permission panel">
            <ShieldOff size={22} />
            <p>{t('errors.noPermissionPage')}</p>
        </div>
    );
}
