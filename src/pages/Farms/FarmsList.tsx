import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Edit2, Trash2, Power, PowerOff, CloudSun } from 'lucide-react';
import { Farm, UserResponse } from '../../types';
import { farmsApi, authApi, farmUsersApi } from '../../api/services';
import { useSession } from '../../auth/session';
import { CODE_MAX_LENGTH } from '../../utils/code';
import {
    AI_REPORT_CROP_OPTIONS,
    hasCropKnowledge,
    KMA_PROVINCE_NAMES,
    isKoreanText
} from '../../constants/aiReport';
import './FarmsList.css';

export default function FarmsList() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    // GET /auth/me/farms: the user's own farms (every farm for a super admin).
    // It carries only the card fields, so the edit form loads the full farm itself.
    const { myFarms: farms, reloadFarms, isSuperAdmin, canAdminFarm } = useSession();
    const [loading, setLoading] = useState(true);
    const [isEditing, setIsEditing] = useState<string | null>(null);
    // Full record of the farm being edited (GET /farms/{id}); null while creating.
    const [editingFarm, setEditingFarm] = useState<Farm | null>(null);
    const [formData, setFormData] = useState<Partial<Farm>>({});
    const [warnAreasText, setWarnAreasText] = useState('');
    const [saving, setSaving] = useState(false);

    // New state for create form dropdowns
    const [users, setUsers] = useState<UserResponse[]>([]);
    const [selectedAdminUserId, setSelectedAdminUserId] = useState('');
    const [selectedCloneSourceId, setSelectedCloneSourceId] = useState('');
    const [dropdownsLoading, setDropdownsLoading] = useState(false);

    useEffect(() => {
        loadFarms();
    }, []);

    const loadFarms = async () => {
        setLoading(true);
        try {
            await reloadFarms();
        } catch (err: any) {
            alert(t('farms.loadFailed', { error: err?.message || 'Unknown error' }));
        } finally {
            setLoading(false);
        }
    };

    const handleCreate = async () => {
        setIsEditing('new');
        setEditingFarm(null);
        setWarnAreasText('');
        setFormData({
            code: '',
            name: '',
            location: '',
            timezone: 'Asia/Seoul',
            default_language: 'en',
            primary_crop: null,
            planting_date: null,
            latitude: null,
            longitude: null,
            weather_grid_nx: null,
            weather_grid_ny: null,
            kma_asos_stn: null,
            kma_mid_land_regid: null,
            kma_mid_ta_regid: null,
            kma_warn_areas: null,
            is_active: true
        });
        setSelectedAdminUserId('');
        setSelectedCloneSourceId('');

        // Load dropdown data (the clone-source list is the farm list already on screen)
        setDropdownsLoading(true);
        try {
            setUsers(await authApi.getUsers());
        } catch (err) {
            console.error('Failed to load dropdown data:', err);
        } finally {
            setDropdownsLoading(false);
        }
    };

    const handleEdit = async (e: React.MouseEvent, farmId: string) => {
        e.stopPropagation();
        try {
            const farm = await farmsApi.getById(farmId);
            setEditingFarm(farm);
            setIsEditing(farm.id);
            setFormData({ ...farm });
            setWarnAreasText((farm.kma_warn_areas || []).join(', '));
        } catch (err) {
            alert(t('farms.loadFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
        }
    };

    const handleDelete = async (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        if (window.confirm(t('farms.confirmDelete'))) {
            try {
                await farmsApi.delete(id);
                loadFarms();
            } catch (err: any) {
                alert(t('farms.deleteFailed', { error: err?.message || 'Unknown error' }));
            }
        }
    };

    const toggleActive = async (e: React.MouseEvent, farm: { id: string; is_active: boolean }) => {
        e.stopPropagation();
        try {
            await farmsApi.update(farm.id, { is_active: !farm.is_active });
            loadFarms();
        } catch (err: any) {
            alert(t('farms.updateFailed', { error: err?.message || 'Unknown error' }));
        }
    };

    const isCreateMode = isEditing === 'new';
    const currentFarm = isEditing && isEditing !== 'new' ? editingFarm : null;
    const showKmaGroup = isCreateMode || Boolean(currentFarm && 'kma_asos_stn' in currentFarm);

    const warnAreaIssues = useMemo(() => {
        const parsed = [...new Set(warnAreasText.split(/[,\n]/).map(a => a.trim()).filter(Boolean))];
        const nonKorean = parsed.filter(a => !isKoreanText(a));
        const provinces = parsed.filter(a => KMA_PROVINCE_NAMES.includes(a));
        return { nonKorean, provinces };
    }, [warnAreasText]);

    const handleSave = async () => {
        const s16 = (v?: string | null) => { const s = (v ?? '').trim(); return s || null; };
        const areas = [...new Set(warnAreasText.split(/[,\n]/).map(a => a.trim()).filter(Boolean))];
        const land = s16(formData.kma_mid_land_regid);
        const ta = s16(formData.kma_mid_ta_regid);

        if (showKmaGroup && (!!land !== !!ta)) {
            alert(t('farms.kmaMidPairError'));
            return;
        }

        const originalFarm = currentFarm;
        const wasCropSupported = hasCropKnowledge(originalFarm?.primary_crop);
        const isCropSupported = hasCropKnowledge(formData.primary_crop);
        if (!isCreateMode && wasCropSupported && !isCropSupported) {
            if (!window.confirm(t('farms.unsupportedCropConfirm'))) {
                return;
            }
        }

        const sanitizeFarmData = (data: Partial<Farm>) => {
            const latitude = data.latitude !== undefined && data.latitude !== null && String(data.latitude).trim() !== '' ? parseFloat(String(data.latitude)) : null;
            const longitude = data.longitude !== undefined && data.longitude !== null && String(data.longitude).trim() !== '' ? parseFloat(String(data.longitude)) : null;
            const weather_grid_nx = data.weather_grid_nx !== undefined && data.weather_grid_nx !== null && String(data.weather_grid_nx).trim() !== '' ? parseInt(String(data.weather_grid_nx), 10) : null;
            const weather_grid_ny = data.weather_grid_ny !== undefined && data.weather_grid_ny !== null && String(data.weather_grid_ny).trim() !== '' ? parseInt(String(data.weather_grid_ny), 10) : null;
            const primary_crop = data.primary_crop !== undefined && data.primary_crop !== null && String(data.primary_crop).trim() !== '' ? String(data.primary_crop).trim() : null;
            const planting_date = data.planting_date !== undefined && data.planting_date !== null && String(data.planting_date).trim() !== '' ? String(data.planting_date).trim() : null;
            
            return {
                ...data,
                timezone: data.timezone || 'Asia/Seoul',
                default_language: data.default_language || 'en',
                primary_crop,
                planting_date,
                latitude: latitude !== null && !isNaN(latitude) ? latitude : null,
                longitude: longitude !== null && !isNaN(longitude) ? longitude : null,
                weather_grid_nx: weather_grid_nx !== null && !isNaN(weather_grid_nx) ? weather_grid_nx : null,
                weather_grid_ny: weather_grid_ny !== null && !isNaN(weather_grid_ny) ? weather_grid_ny : null,
                ...(showKmaGroup ? {
                    kma_asos_stn: s16(data.kma_asos_stn),
                    kma_mid_land_regid: land,
                    kma_mid_ta_regid: ta,
                    kma_warn_areas: areas.length ? areas : null
                } : {}),
                is_active: data.is_active !== undefined ? !!data.is_active : true
            };
        };

        const sanitizedData = sanitizeFarmData(formData);

        if (isEditing === 'new') {
            // Validate admin user selection
            if (!selectedAdminUserId) {
                alert(t('farms.adminUserPlaceholder'));
                return;
            }

            setSaving(true);
            try {
                // Step 1: Create farm
                const newFarm = await farmsApi.create(sanitizedData as Omit<Farm, 'id' | 'created_at'>);

                // Step 2 & 3: Assign admin + Clone (parallel, both depend on step 1)
                const parallelTasks: Promise<unknown>[] = [
                    farmUsersApi.create({
                        farm_id: newFarm.id,
                        user_id: selectedAdminUserId,
                        role: 'admin'
                    })
                ];

                if (selectedCloneSourceId) {
                    parallelTasks.push(
                        farmsApi.clone(selectedCloneSourceId, { target_farm_id: newFarm.id })
                    );
                }

                const results = await Promise.allSettled(parallelTasks);

                // Check results
                const adminResult = results[0];
                const cloneResult = results.length > 1 ? results[1] : null;

                if (adminResult.status === 'rejected') {
                    alert(t('farms.assignAdminFailed', { error: adminResult.reason?.message || 'Unknown error' }));
                } else if (cloneResult && cloneResult.status === 'rejected') {
                    alert(t('farms.cloneFailed', { error: cloneResult.reason?.message || 'Unknown error' }));
                } else if (cloneResult && cloneResult.status === 'fulfilled') {
                    const cloneData = cloneResult.value as { zones: number; devices: number; registers: number; automations: number };
                    alert(t('farms.cloneSuccess', cloneData));
                } else {
                    alert(t('farms.createSuccess'));
                }

                setIsEditing(null);
                loadFarms();
            } catch (err: any) {
                alert(t('farms.createFailed', { error: err?.message || 'Unknown error' }));
            } finally {
                setSaving(false);
            }
        } else if (isEditing) {
            setSaving(true);
            try {
                await farmsApi.update(isEditing, sanitizedData);
                setIsEditing(null);
                loadFarms();
            } catch (err: any) {
                alert(t('farms.updateFailed', { error: err?.message || 'Unknown error' }));
            } finally {
                setSaving(false);
            }
        }
    };

    const navigateToDetails = (id: string, e?: React.MouseEvent) => {
        if (e && (e.target as HTMLElement).closest('button')) return;
        navigate(`/farms/${id}`);
    };

    return (
        <div className="farms-container">
            <div className="page-header">
                <h2>{t('farms.title')}</h2>
                {/* Creating (and cloning into) a farm is super admin only. */}
                {isSuperAdmin && (
                    <button className="primary flex-center" onClick={handleCreate}>
                        <Plus size={18} /> {t('btn.create')}
                    </button>
                )}
            </div>

            {loading ? (
                <div className="loading">{t('common.loading')}</div>
            ) : (
                <div className="farms-grid">
                    {farms.map(farm => (
                        <div
                            key={farm.id}
                            className={`farm-card panel ${!farm.is_active ? 'inactive' : ''}`}
                            onClick={(e) => navigateToDetails(farm.id, e)}
                        >
                            <div className="farm-card-header">
                                <h3>{farm.name}</h3>
                                <span className="farm-code">{farm.code}</span>
                            </div>

                            <div className="farm-card-body">
                                <p><strong>{t('farms.location')}:</strong> {farm.location}</p>
                                <div className="status-badge">
                                    {farm.is_active ? (
                                        <><Power size={14} className="active-icon" /> {t('farms.active')}</>
                                    ) : (
                                        <><PowerOff size={14} className="inactive-icon" /> {t('farms.inactive')}</>
                                    )}
                                </div>
                            </div>

                            {/* Editing a farm needs its farm admin; deleting it, a super admin. */}
                            {canAdminFarm(farm.id) && (
                                <div className="card-actions">
                                    <button title="Toggle Active" onClick={(e) => toggleActive(e, farm)} className="action-btn">
                                        {farm.is_active ? <PowerOff size={16} /> : <Power size={16} />}
                                    </button>
                                    <button title="Edit" onClick={(e) => handleEdit(e, farm.id)} className="action-btn">
                                        <Edit2 size={16} />
                                    </button>
                                    {isSuperAdmin && (
                                        <button title="Delete" onClick={(e) => handleDelete(e, farm.id)} className="action-btn delete">
                                            <Trash2 size={16} />
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Basic Edit/Create Modal (Can be improved to use proper Dialog) */}
            {isEditing && (
                <div className="modal-overlay">
                    <div className="modal-content panel modal-large">
                        <h3>{isCreateMode ? t('farms.newFarm') : t('farms.editFarm')}</h3>
                        <div className="form-grid">
                            <div className="form-group">
                                <label>{t('farms.farmCode')} <span className="required">*</span></label>
                                <input
                                    maxLength={CODE_MAX_LENGTH}
                                    value={formData.code || ''}
                                    onChange={e => setFormData({ ...formData, code: e.target.value })}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.name')} <span className="required">*</span></label>
                                <input
                                    value={formData.name || ''}
                                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.location')}</label>
                                <input
                                    value={formData.location || ''}
                                    onChange={e => setFormData({ ...formData, location: e.target.value })}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.timezone')}</label>
                                <select
                                    value={formData.timezone || 'Asia/Seoul'}
                                    onChange={e => setFormData({ ...formData, timezone: e.target.value })}
                                >
                                    <option value="Asia/Seoul">Asia/Seoul</option>
                                    <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh</option>
                                    <option value="Asia/Tokyo">Asia/Tokyo</option>
                                    <option value="UTC">UTC</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('farms.defaultLanguage')}</label>
                                <select
                                    value={formData.default_language || 'en'}
                                    onChange={e => setFormData({ ...formData, default_language: e.target.value })}
                                >
                                    <option value="en">English (en)</option>
                                    <option value="ko">Korean (ko)</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('farms.primaryCrop')}</label>
                                <input
                                    list="crop-options"
                                    value={formData.primary_crop || ''}
                                    onChange={e => setFormData({ ...formData, primary_crop: e.target.value })}
                                    placeholder="e.g. lemon"
                                />
                                <datalist id="crop-options">
                                    {AI_REPORT_CROP_OPTIONS.map(opt => (
                                        <option key={opt} value={opt} />
                                    ))}
                                </datalist>
                                {Boolean(formData.primary_crop && formData.primary_crop.trim() && !hasCropKnowledge(formData.primary_crop)) && (
                                    <div style={{ color: '#eab308', fontSize: '0.82rem', marginTop: '4px' }}>
                                        {t('farms.unsupportedCropWarning')}
                                    </div>
                                )}
                            </div>
                            <div className="form-group">
                                <label>{t('farms.plantingDate')}</label>
                                <input
                                    type="date"
                                    value={formData.planting_date || ''}
                                    onChange={e => setFormData({ ...formData, planting_date: e.target.value })}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.latitude')}</label>
                                <input
                                    type="number"
                                    step="any"
                                    value={formData.latitude ?? ''}
                                    onChange={e => setFormData({ ...formData, latitude: e.target.value as any })}
                                    placeholder="e.g. 37.5665"
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.longitude')}</label>
                                <input
                                    type="number"
                                    step="any"
                                    value={formData.longitude ?? ''}
                                    onChange={e => setFormData({ ...formData, longitude: e.target.value as any })}
                                    placeholder="e.g. 126.9780"
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.weatherGridNx')}</label>
                                <input
                                    type="number"
                                    step="1"
                                    value={formData.weather_grid_nx ?? ''}
                                    onChange={e => setFormData({ ...formData, weather_grid_nx: e.target.value as any })}
                                    placeholder="e.g. 60"
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('farms.weatherGridNy')}</label>
                                <input
                                    type="number"
                                    step="1"
                                    value={formData.weather_grid_ny ?? ''}
                                    onChange={e => setFormData({ ...formData, weather_grid_ny: e.target.value as any })}
                                    placeholder="e.g. 127"
                                />
                            </div>
                            {showKmaGroup && (
                                <div className="form-group full-width kma-section-card">
                                    <div className="kma-section-header">
                                        <div className="kma-section-title">
                                            <CloudSun size={18} className="kma-section-icon" />
                                            <span>{t('farms.kmaGroupTitle')}</span>
                                        </div>
                                        <span className="kma-badge">{t('common.optional')}</span>
                                    </div>
                                    <div className="kma-codes-row">
                                        <div className="form-group">
                                            <label>{t('farms.kmaAsosStn')}</label>
                                            <input
                                                maxLength={16}
                                                value={formData.kma_asos_stn || ''}
                                                onChange={e => setFormData({ ...formData, kma_asos_stn: e.target.value })}
                                                placeholder="261"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label>{t('farms.kmaMidLandRegid')}</label>
                                            <input
                                                maxLength={16}
                                                value={formData.kma_mid_land_regid || ''}
                                                onChange={e => setFormData({ ...formData, kma_mid_land_regid: e.target.value })}
                                                placeholder="11F20000"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label>{t('farms.kmaMidTaRegid')}</label>
                                            <input
                                                maxLength={16}
                                                value={formData.kma_mid_ta_regid || ''}
                                                onChange={e => setFormData({ ...formData, kma_mid_ta_regid: e.target.value })}
                                                placeholder="21F20801"
                                            />
                                        </div>
                                    </div>
                                    <div className="kma-warn-group">
                                        <label>{t('farms.kmaWarnAreas')}</label>
                                        <textarea
                                            rows={2}
                                            value={warnAreasText}
                                            onChange={e => setWarnAreasText(e.target.value)}
                                            placeholder={t('farms.kmaWarnAreasPlaceholder')}
                                        />
                                        {warnAreaIssues.nonKorean.length > 0 && (
                                            <div style={{ color: '#eab308', fontSize: '0.82rem', marginTop: '4px' }}>
                                                {t('farms.kmaWarnAreasNonKorean', { areas: warnAreaIssues.nonKorean.join(', ') })}
                                            </div>
                                        )}
                                        {warnAreaIssues.provinces.length > 0 && (
                                            <div style={{ color: '#eab308', fontSize: '0.82rem', marginTop: '4px' }}>
                                                {t('farms.kmaWarnAreasProvince', { provinces: warnAreaIssues.provinces.join(', ') })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                            <div className="form-group full-width checkbox-group" style={{ marginTop: '8px' }}>
                                <input
                                    type="checkbox"
                                    id="farm-active-checkbox"
                                    checked={formData.is_active ?? true}
                                    onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                                />
                                <label htmlFor="farm-active-checkbox">{t('farms.isActive')}</label>
                            </div>

                            {/* New dropdowns — only in create mode */}
                            {isCreateMode && (
                                <>
                                    <div className="form-group">
                                        <label>{t('farms.adminUser')} <span className="required">*</span></label>
                                        <select
                                            value={selectedAdminUserId}
                                            onChange={e => setSelectedAdminUserId(e.target.value)}
                                            disabled={dropdownsLoading}
                                        >
                                            <option value="">{dropdownsLoading ? t('common.loading') : t('farms.adminUserPlaceholder')}</option>
                                            {users.map(user => (
                                                <option key={user.id} value={user.id}>
                                                    {user.username || user.email}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="form-group">
                                        <label>{t('farms.cloneSource')}</label>
                                        <select
                                            value={selectedCloneSourceId}
                                            onChange={e => setSelectedCloneSourceId(e.target.value)}
                                            disabled={dropdownsLoading}
                                        >
                                            <option value="">{dropdownsLoading ? t('common.loading') : t('farms.cloneSourcePlaceholder')}</option>
                                            {farms.map(farm => (
                                                <option key={farm.id} value={farm.id}>
                                                    {farm.name} ({farm.code})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="modal-actions">
                            <button onClick={() => setIsEditing(null)} disabled={saving}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={handleSave} disabled={saving}>
                                {saving ? t('farms.saving') : t('btn.save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
