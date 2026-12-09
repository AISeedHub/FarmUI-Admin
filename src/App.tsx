import { useState, useEffect, useCallback, ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from './pages/Login';
import AdminLayout from './layouts/AdminLayout';
import Overview from './pages/Overview/Overview';
import FarmsList from './pages/Farms/FarmsList';
import FarmDetail from './pages/Farms/FarmDetail';
import UsersList from './pages/Users/UsersList';
import RolesList from './pages/Roles/RolesList';
import FleetAnalytics from './pages/Analytics/FleetAnalytics';
import SystemHealth from './pages/Health/SystemHealth';
import NotificationsManager from './pages/Notifications/NotificationsManager';
import AiUsage from './pages/AiUsage/AiUsage';
import SessionProvider from './auth/SessionProvider';
import { useSession } from './auth/session';
import NoPermission from './components/NoPermission';
import { SessionEndReason } from './api/services';
import { isTokenValid, getTokenRemainingTime } from './utils/auth';

// Signed out → login page, remembering where the user was so login can return there.
function RequireAuth({ isAuthenticated, children }: { isAuthenticated: boolean; children: ReactNode }) {
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <>{children}</>;
}

// Screens whose data only super admins may read. Rendering the screen for anyone
// else would only collect 403s, so they get the no-permission notice instead.
function SuperAdminOnly({ children }: { children: ReactNode }) {
  const { isSuperAdmin } = useSession();
  return isSuperAdmin ? <>{children}</> : <NoPermission />;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return isTokenValid(localStorage.getItem('access_token'));
  });
  // Why the last session ended on its own, for the login page to explain.
  const [sessionEnd, setSessionEnd] = useState<SessionEndReason | null>(null);

  const handleLogout = useCallback(() => {
    setIsAuthenticated(false);
    localStorage.removeItem('access_token');
  }, []);

  const handleLogin = useCallback(() => {
    setSessionEnd(null);
    setIsAuthenticated(true);
  }, []);

  // Listen to 401 / inactive-user events and schedule auto-logout when JWT expires
  useEffect(() => {
    const handleAuthExpired = (e: Event) => {
      setSessionEnd((e as CustomEvent<{ reason?: SessionEndReason }>).detail?.reason ?? 'expired');
      handleLogout();
    };

    window.addEventListener('auth:expired', handleAuthExpired);

    if (isAuthenticated) {
      const token = localStorage.getItem('access_token');
      if (!isTokenValid(token)) {
        setSessionEnd('expired');
        handleLogout();
      } else {
        const remainingMs = getTokenRemainingTime(token);
        if (remainingMs > 0) {
          const timer = setTimeout(() => {
            setSessionEnd('expired');
            handleLogout();
          }, remainingMs);
          return () => {
            clearTimeout(timer);
            window.removeEventListener('auth:expired', handleAuthExpired);
          };
        }
      }
    }

    return () => {
      window.removeEventListener('auth:expired', handleAuthExpired);
    };
  }, [isAuthenticated, handleLogout]);

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={<Login isAuthenticated={isAuthenticated} onLogin={handleLogin} sessionEnd={sessionEnd} />}
        />

        {/* Protected Routes */}
        <Route
          path="/"
          element={
            <RequireAuth isAuthenticated={isAuthenticated}>
              <SessionProvider onLogout={handleLogout}>
                <AdminLayout onLogout={handleLogout} />
              </SessionProvider>
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="overview" element={<Overview />} />
          <Route path="farms" element={<FarmsList />} />
          <Route path="farms/:id" element={<FarmDetail />} />
          <Route path="users" element={<UsersList />} />
          <Route path="notifications" element={<SuperAdminOnly><NotificationsManager /></SuperAdminOnly>} />
          <Route path="roles" element={<RolesList />} />
          <Route path="analytics" element={<FleetAnalytics />} />
          <Route path="ai-usage" element={<SuperAdminOnly><AiUsage /></SuperAdminOnly>} />
          <Route path="health" element={<SuperAdminOnly><SystemHealth /></SuperAdminOnly>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
