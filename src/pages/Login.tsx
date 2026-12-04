import { useState } from 'react';
import { Navigate, useLocation, useNavigate, Location } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { authApi, ApiError, SessionEndReason } from '../api/services';
import LanguageSelector from '../components/LanguageSelector';
import './Login.css';

interface LoginProps {
    isAuthenticated: boolean;
    onLogin: () => void;
    // Set when the previous session ended on its own (expired token, deactivated account).
    sessionEnd: SessionEndReason | null;
}

export default function Login({ isAuthenticated, onLogin, sessionEnd }: LoginProps) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    // The page the user was on when the session ended (set by RequireAuth in App.tsx).
    const from = (location.state as { from?: Location } | null)?.from;
    const returnTo = from ? `${from.pathname}${from.search}${from.hash}` : '/overview';

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        try {
            const response = await authApi.login({
                username,
                password
            });

            localStorage.setItem('access_token', response.access_token);
            onLogin();
            navigate(returnTo, { replace: true });
        } catch (err: any) {
            if (err instanceof ApiError && err.status === 400 && err.detail === 'Inactive user') {
                setError(t('auth.inactiveUser'));
            } else {
                setError(err.message || 'Login failed. Please check your credentials.');
            }
        } finally {
            setIsLoading(false);
        }
    };

    const sessionNotice = sessionEnd === 'inactive'
        ? t('auth.inactiveUser')
        : sessionEnd === 'expired' ? t('auth.sessionExpired') : '';

    const [isScanning, setIsScanning] = useState(false);

    const handleLanguageChange = () => {
        setIsScanning(true);
        setTimeout(() => {
            setIsScanning(false);
        }, 1000);
    };

    if (isAuthenticated) {
        return <Navigate to={returnTo} replace />;
    }

    return (
        <div className={`login-container ${isScanning ? 'scanning-active' : ''}`}>
            {isScanning && <div className="cyber-scanner-beam" />}
            {isScanning && <div className="cyber-scanner-grid" />}

            <div className="login-panel panel">
                <div className="login-header">
                    <h2>{t('farms.title')}</h2>
                    <LanguageSelector onLanguageChange={handleLanguageChange} />
                </div>

                <form onSubmit={handleLogin}>
                    <div className="form-group">
                        <label>{t('username')}</label>
                        <input
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="username"
                        />
                    </div>
                    <div className="form-group">
                        <label>{t('password')}</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="admin"
                        />
                    </div>

                    {error
                        ? <div className="error-text">{error}</div>
                        : sessionNotice && <div className="error-text">{sessionNotice}</div>}

                    <button type="submit" className="primary full-width mt-4" disabled={isLoading}>
                        {isLoading ? 'Logging in...' : t('login')}
                    </button>
                </form>
            </div>
        </div>
    );
}
