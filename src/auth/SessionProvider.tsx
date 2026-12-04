import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi } from '../api/services';
import { MyFarmResponse, UserResponse } from '../types';
import { Session, SessionContext } from './session';

interface SessionProviderProps {
    children: ReactNode;
    onLogout: () => void;
}

export default function SessionProvider({ children, onLogout }: SessionProviderProps) {
    const { t } = useTranslation();
    const [me, setMe] = useState<UserResponse | null>(null);
    const [myFarms, setMyFarms] = useState<MyFarmResponse[]>([]);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            const [user, farms] = await Promise.all([authApi.getMe(), authApi.getMyFarms()]);
            setMe(user);
            setMyFarms(farms);
        } catch (err) {
            // 401 and "Inactive user" have already ended the session (services.ts),
            // which sends the user to the login page; this is for everything else.
            setError(err instanceof Error ? err.message : 'Unknown error');
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const reloadFarms = useCallback(async () => {
        const farms = await authApi.getMyFarms();
        setMyFarms(farms);
        return farms;
    }, []);

    const session = useMemo<Session | null>(() => {
        if (!me) return null;
        const isSuperAdmin = me.global_role === 'super_admin';
        const roles = new Map(myFarms.map(f => [f.id, f.role]));
        return {
            me,
            myFarms,
            isSuperAdmin,
            farmRole: farmId => roles.get(farmId) ?? null,
            canAdminFarm: farmId => isSuperAdmin || roles.get(farmId) === 'admin',
            canManageMembers: isSuperAdmin || myFarms.some(f => f.role === 'admin'),
            reloadFarms,
        };
    }, [me, myFarms, reloadFarms]);

    if (!session) {
        if (!error) return <div className="session-state">{t('common.loading')}</div>;
        return (
            <div className="session-state">
                <p>{t('session.loadFailed', { error })}</p>
                <div className="session-state-actions">
                    <button className="primary" onClick={load}>{t('btn.retry')}</button>
                    <button onClick={onLogout}>{t('nav.logout')}</button>
                </div>
            </div>
        );
    }

    return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}
