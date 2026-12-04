import { createContext, useContext } from 'react';
import { MyFarmResponse, UserResponse } from '../types';

export type FarmRole = 'admin' | 'operator' | 'viewer';

// Who is signed in and what they may do, read once from GET /auth/me and
// GET /auth/me/farms when the admin shell mounts. FarmBE stays the real gate:
// this only decides which actions the UI offers.
export interface Session {
    me: UserResponse;
    // Farms the user belongs to (every farm for a super admin, role null).
    myFarms: MyFarmResponse[];
    isSuperAdmin: boolean;
    // The user's role in one farm; null when not a member or a super admin.
    farmRole: (farmId: string) => FarmRole | null;
    // Farm admin of this farm, or super admin: farm configuration and membership.
    canAdminFarm: (farmId: string) => boolean;
    // Super admin, or admin of at least one farm: may open the user/membership screen.
    canManageMembers: boolean;
    // Re-read /auth/me/farms after a farm is created, deleted or edited.
    reloadFarms: () => Promise<MyFarmResponse[]>;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
    const session = useContext(SessionContext);
    if (!session) throw new Error('useSession must be used inside <SessionProvider>');
    return session;
}
