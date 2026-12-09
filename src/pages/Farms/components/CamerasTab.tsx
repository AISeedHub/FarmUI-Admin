import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, AlertTriangle, RefreshCw, Plus, Pencil, Trash2, Video, VideoOff, Eye, EyeOff, Copy, Check, MapPin } from 'lucide-react';
import { camerasApi, zonesApi } from '../../../api/services';
import { Camera, CameraCreate, CameraUpdate, StreamProtocol, Zone } from '../../../types';
import { displayNamesToText, emptyDisplayNamesText, parseDisplayNamesText, localizedName } from '../../../utils/displayNames';
import { CODE_MAX_LENGTH } from '../../../utils/code';
import './CamerasTab.css';

interface CamerasTabProps {
    farmId: string;
    zones: Zone[];
    // Called after a camera-zone is created via the shared /zones API so the parent
    // can refresh its zone list (the picker reads zones from props).
    onZonesChanged?: () => void | Promise<void>;
    // Camera and camera-zone writes need the farm's admin (or a super admin).
    // Without it the tab is read-only: no create / edit / toggle / delete.
    canEdit: boolean;
}

const PROTOCOLS: StreamProtocol[] = ['webrtc', 'hls', 'rtsp'];

// Shared per-farm code slug (zone codes share a namespace with sensor/actuator zones).
// Capped like every other code: a longer value is refused by Postgres and comes back as
// an opaque network error, so a long camera name is truncated here instead of sent.
const slug = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '_').replace(/[^a-z0-9_-]/g, '').slice(0, CODE_MAX_LENGTH);

// A camera-zone is a shared `zones` row with no modbus unit (default_unit_id == null).
const isCameraZone = (z: Zone) => z.default_unit_id == null;

// Editable shape backing the modal form. display_names is edited as raw JSON text
// (displayNamesStr) and parsed on save — same convention as the zone/device modals.
// Camera-zones are created in their own modal, not inline here.
type CameraForm = Partial<Camera> & {
    displayNamesStr?: string;
};

export default function CamerasTab({ farmId, zones, onZonesChanged, canEdit }: CamerasTabProps) {
    const { t, i18n } = useTranslation();

    const [cameras, setCameras] = useState<Camera[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [zoneFilter, setZoneFilter] = useState<string>('all'); // 'all' | 'unassigned' | zoneId

    // Modal state (null editId → create)
    const [modalOpen, setModalOpen] = useState(false);
    const [editId, setEditId] = useState<string | null>(null);
    const [form, setForm] = useState<CameraForm>({});
    const [saving, setSaving] = useState(false);
    const [revealUrl, setRevealUrl] = useState(false); // reveal stream_url inside the modal

    // Independent "create camera-zone" sub-modal (opens over the camera form).
    const [zoneModalOpen, setZoneModalOpen] = useState(false);
    const [zoneForm, setZoneForm] = useState<{ name?: string; code?: string; displayNamesStr?: string }>({});
    const [savingZone, setSavingZone] = useState(false);

    // Per-card reveal + copy feedback for the (credential-bearing) stream_url.
    const [revealed, setRevealed] = useState<Record<string, boolean>>({});
    const [copiedId, setCopiedId] = useState<string | null>(null);

    useEffect(() => {
        if (farmId) loadData();
    }, [farmId]);

    const loadData = async () => {
        setLoading(true);
        setError(null);
        try {
            const list = await camerasApi.getByFarm(farmId);
            list.sort((a, b) => a.display_order - b.display_order || a.code.localeCompare(b.code));
            setCameras(list);
        } catch (err: any) {
            console.error('Failed to load cameras:', err);
            setError(err?.message || 'Failed to load cameras');
        } finally {
            setLoading(false);
        }
    };

    const zoneName = (zoneId: string | null) => {
        if (!zoneId) return t('detail.unassigned');
        const z = zones.find(zz => zz.id === zoneId);
        if (!z) return t('detail.unassigned');
        return localizedName(z, i18n.language);
    };

    const cameraName = (cam: Camera) => localizedName(cam, i18n.language);

    const getCamStreamUrl = (c: Camera | CameraForm) => c.stream_url ?? (c as any).rtsp_url ?? null;

    const maskUrl = (url?: string | null) => {
        if (!url) return '—';
        // Hide credentials and host; keep the scheme so it still reads cleanly.
        if (url.includes('://')) {
            const scheme = url.split('://')[0];
            return `${scheme}://••••••••••••`;
        }
        return '••••••••••••';
    };

    const openCreate = () => {
        setEditId(null);
        setRevealUrl(false);
        setForm({
            is_active: true,
            stream_protocol: 'webrtc',
            display_order: cameras.length,
            zone_id: zoneFilter !== 'all' && zoneFilter !== 'unassigned' ? zoneFilter : null,
            displayNamesStr: emptyDisplayNamesText(),
            stream_url: '',
        });
        setModalOpen(true);
    };

    const openEdit = (cam: Camera) => {
        setEditId(cam.id);
        setRevealUrl(false);
        setForm({
            ...cam,
            stream_url: getCamStreamUrl(cam) || '',
            displayNamesStr: displayNamesToText(cam.display_names),
        });
        setModalOpen(true);
    };

    // Independent camera-zone creation. On success it refreshes the parent zone list
    // (so the picker updates) and auto-selects the new zone in the camera form.
    const openZoneModal = () => {
        setZoneForm({ displayNamesStr: emptyDisplayNamesText() });
        setZoneModalOpen(true);
    };

    const handleSaveZone = async () => {
        const name = zoneForm.name?.trim();
        const code = zoneForm.code?.trim();
        if (!name || !code) {
            alert(t('camera.vZoneRequired'));
            return;
        }
        // Zone code shares a per-farm namespace with sensor/actuator zones, so check against
        // ALL zones (the BE may surface a raw 500 on the unique-constraint hit).
        if (zones.some(z => z.code.toLowerCase() === code.toLowerCase())) {
            alert(t('camera.zoneCodeTaken', { code }));
            return;
        }
        // Blank entries of the pre-filled scaffold are dropped; null → no display names.
        const zoneDn = parseDisplayNamesText(zoneForm.displayNamesStr);
        if (!zoneDn.ok) {
            alert(t('detail.invalidJson'));
            return;
        }
        setSavingZone(true);
        try {
            const newZone = await zonesApi.create({
                farm_id: farmId,
                code,
                name,
                display_names: zoneDn.value,
                description: 'Camera zone',
                default_unit_id: null, // camera-zone marker
                display_order: 0,
                is_active: true,
            });
            await onZonesChanged?.();                       // refresh parent zones → picker updates
            setForm(f => ({ ...f, zone_id: newZone.id }));  // auto-select the fresh zone
            setZoneModalOpen(false);
            setZoneForm({});
            alert(t('camera.zoneCreateSuccess'));
        } catch (err: any) {
            alert(t('camera.zoneSaveFailed', { error: err?.message || 'Unknown error' }));
        } finally {
            setSavingZone(false);
        }
    };

    const handleSave = async () => {
        // Required-field guard mirrors the backend constraints.
        if (!form.code?.trim() || !form.name?.trim()) {
            alert(t('camera.vRequired'));
            return;
        }

        // Parse display_names JSON (optional). Blank entries of the pre-filled
        // scaffold are dropped, so an untouched one clears rather than writing "".
        const dn = parseDisplayNamesText(form.displayNamesStr);
        if (!dn.ok) {
            alert(t('detail.invalidJson'));
            return;
        }

        setSaving(true);
        try {
            // Zone assignment is a plain field here — camera-zones are created separately
            // in their own modal, so this is a single write.
            const base = {
                zone_id: form.zone_id || null,
                code: form.code.trim(),
                name: form.name.trim(),
                display_names: dn.value,
                description: form.description?.trim() || null,
                stream_url: form.stream_url?.trim() || null,
                stream_key: form.stream_key?.trim() || null,
                stream_protocol: form.stream_protocol || 'webrtc',
                is_active: form.is_active ?? true,
                display_order: Number(form.display_order) || 0,
            };

            if (editId === null) {
                await camerasApi.create({ farm_id: farmId, ...base } as CameraCreate);
                alert(t('camera.createSuccess'));
            } else {
                await camerasApi.update(editId, base as CameraUpdate);
                alert(t('camera.updateSuccess'));
            }
            setModalOpen(false);
            loadData();
        } catch (err: any) {
            alert(t('camera.saveFailed', { error: err?.message || 'Unknown error' }));
        } finally {
            setSaving(false);
        }
    };

    const handleToggleActive = async (cam: Camera) => {
        // Optimistic flip, then persist; revert on failure.
        setCameras(prev => prev.map(c => c.id === cam.id ? { ...c, is_active: !c.is_active } : c));
        try {
            await camerasApi.update(cam.id, { is_active: !cam.is_active });
        } catch (err: any) {
            setCameras(prev => prev.map(c => c.id === cam.id ? { ...c, is_active: cam.is_active } : c));
            alert(t('camera.saveFailed', { error: err?.message || 'Unknown error' }));
        }
    };

    const handleDelete = async (cam: Camera) => {
        if (!window.confirm(t('camera.deleteConfirm', { name: cameraName(cam) }))) return;
        try {
            await camerasApi.delete(cam.id);
            loadData();
        } catch (err: any) {
            alert(t('camera.deleteFailed', { error: err?.message || 'Unknown error' }));
        }
    };

    const handleCopyUrl = async (cam: Camera) => {
        const url = getCamStreamUrl(cam);
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            setCopiedId(cam.id);
            setTimeout(() => setCopiedId(prev => (prev === cam.id ? null : prev)), 1500);
        } catch {
            // Clipboard may be blocked (non-secure context); ignore silently.
        }
    };

    const filtered = cameras.filter(cam => {
        if (zoneFilter === 'all') return true;
        if (zoneFilter === 'unassigned') return !cam.zone_id;
        return cam.zone_id === zoneFilter;
    });

    const activeCount = cameras.filter(c => c.is_active).length;
    const zonesCovered = new Set(cameras.filter(c => c.zone_id).map(c => c.zone_id)).size;
    // Only camera-zones are offered for assignment / filtering (modbus zones live in Config).
    const cameraZones = zones.filter(isCameraZone);

    if (loading) {
        return (
            <div className="cameras-tab loading-state">
                <Loader2 className="spinner" size={24} />
                <span>{t('common.loading')}</span>
            </div>
        );
    }

    if (error) {
        return (
            <div className="cameras-tab error-state">
                <AlertTriangle size={24} />
                <span>{error}</span>
                <button className="secondary-btn" onClick={loadData}>
                    <RefreshCw size={14} /> {t('preset.retry')}
                </button>
            </div>
        );
    }

    return (
        <div className="cameras-tab">
            <div className="metrics-row">
                <div className="metric-box">
                    <span className="label">{t('camera.total')}</span>
                    <span className="value">{cameras.length}</span>
                </div>
                <div className="metric-box">
                    <span className="label">{t('camera.active')}</span>
                    <span className="value">{activeCount}</span>
                </div>
                <div className="metric-box">
                    <span className="label">{t('camera.inactive')}</span>
                    <span className="value">{cameras.length - activeCount}</span>
                </div>
                <div className="metric-box">
                    <span className="label">{t('camera.zonesCovered')}</span>
                    <span className="value">{zonesCovered}</span>
                </div>
            </div>

            <div className="cameras-section panel">
                <div className="section-header">
                    <div>
                        <h3>{t('camera.title')}</h3>
                        <p>{t('camera.desc')}</p>
                    </div>
                    <div className="actions">
                        <select
                            className="zone-filter"
                            value={zoneFilter}
                            onChange={e => setZoneFilter(e.target.value)}
                        >
                            <option value="all">{t('camera.allZones')}</option>
                            {cameraZones.map(z => (
                                <option key={z.id} value={z.id}>
                                    {localizedName(z, i18n.language)}
                                </option>
                            ))}
                            {cameras.some(c => !c.zone_id) && (
                                <option value="unassigned">{t('detail.unassigned')}</option>
                            )}
                        </select>
                        {canEdit && (
                            <button className="primary-btn flex-center" onClick={openCreate}>
                                <Plus size={14} />
                                {t('camera.newCamera')}
                            </button>
                        )}
                    </div>
                </div>

                {filtered.length === 0 ? (
                    <div className="cameras-empty">
                        <VideoOff size={28} />
                        <span>{cameras.length === 0 ? t('camera.empty') : t('camera.emptyFiltered')}</span>
                    </div>
                ) : (
                    <div className="camera-grid">
                        {filtered.map(cam => (
                            <div className={`camera-card ${cam.is_active ? '' : 'inactive'}`} key={cam.id}>
                                <div className="camera-thumb">
                                    {cam.is_active ? <Video size={26} /> : <VideoOff size={26} />}
                                    <span className={`protocol-badge ${cam.stream_protocol}`}>
                                        {cam.stream_protocol.toUpperCase()}
                                    </span>
                                    <span className={`status-pill ${cam.is_active ? 'on' : 'off'}`}>
                                        {cam.is_active ? t('camera.statusOn') : t('camera.statusOff')}
                                    </span>
                                </div>

                                <div className="camera-body">
                                    <div className="camera-title-row">
                                        <h4 title={cameraName(cam)}>{cameraName(cam)}</h4>
                                        <code className="camera-code">{cam.code}</code>
                                    </div>

                                    <div className="camera-zone">
                                        <MapPin size={12} />
                                        <span>{zoneName(cam.zone_id)}</span>
                                    </div>

                                    {cam.description && <p className="camera-desc">{cam.description}</p>}

                                    <div className="camera-meta">
                                        <span className="meta-item">
                                            <span className="meta-label">{t('camera.streamKey')}</span>
                                            <span className="meta-value">{cam.stream_key || '—'}</span>
                                        </span>
                                        <span className="meta-item">
                                            <span className="meta-label">{t('detail.order')}</span>
                                            <span className="meta-value">{cam.display_order}</span>
                                        </span>
                                    </div>

                                    {(() => {
                                        const url = getCamStreamUrl(cam);
                                        return (
                                            <div className="rtsp-row">
                                                <span className="rtsp-label">URL</span>
                                                <code className="rtsp-url">
                                                    {url ? (revealed[cam.id] ? url : maskUrl(url)) : '—'}
                                                </code>
                                                {url && (
                                                    <>
                                                        <button
                                                            className="icon-btn"
                                                            title={revealed[cam.id] ? t('camera.hideUrl') : t('camera.revealUrl')}
                                                            onClick={() => setRevealed(prev => ({ ...prev, [cam.id]: !prev[cam.id] }))}
                                                        >
                                                            {revealed[cam.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                                                        </button>
                                                        <button
                                                            className="icon-btn"
                                                            title={t('camera.copyUrl')}
                                                            onClick={() => handleCopyUrl(cam)}
                                                        >
                                                            {copiedId === cam.id ? <Check size={13} className="copied" /> : <Copy size={13} />}
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>

                                {/* On/off state is already on the thumbnail's status pill. */}
                                {canEdit && (
                                    <div className="camera-footer">
                                        <div
                                            className={`toggle ${cam.is_active ? 'on' : 'off'}`}
                                            title={t('camera.toggleTip')}
                                            onClick={() => handleToggleActive(cam)}
                                        >
                                            <div className="knob"></div>
                                        </div>
                                        <div className="footer-actions">
                                            <button className="icon-btn" title={t('camera.editTip')} onClick={() => openEdit(cam)}>
                                                <Pencil size={13} />
                                            </button>
                                            <button className="icon-btn danger" title={t('camera.deleteTip')} onClick={() => handleDelete(cam)}>
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {modalOpen && (
                <div className="modal-overlay" onClick={() => !saving && setModalOpen(false)}>
                    <div className="modal-content panel modal-large" onClick={e => e.stopPropagation()}>
                        <h3>{editId === null ? t('camera.createTitle') : t('camera.editTitle')}</h3>
                        <div className="form-grid">
                            <div className="form-group">
                                <label>{t('camera.fName')}</label>
                                <input
                                    value={form.name || ''}
                                    onChange={e => {
                                        const val = e.target.value;
                                        setForm(f => ({
                                            ...f,
                                            name: val,
                                            // Auto-derive code from name only while creating.
                                            code: editId === null ? slug(val) : f.code,
                                        }));
                                    }}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('camera.fCode')}</label>
                                <input maxLength={CODE_MAX_LENGTH} value={form.code || ''} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} />
                            </div>

                            <div className="form-group full-width">
                                <label>{t('detail.displayNamesJson')}</label>
                                <textarea
                                    rows={4}
                                    value={form.displayNamesStr ?? ''}
                                    onChange={e => setForm(f => ({ ...f, displayNamesStr: e.target.value }))}
                                />
                            </div>

                            <div className="form-group full-width">
                                <label>{t('detail.description')}</label>
                                <input value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
                            </div>

                            <div className="form-group full-width">
                                <label className="label-with-hint">
                                    {t('camera.fStreamUrl')}
                                    <span className="cred-warning">{t('camera.rtspWarning')}</span>
                                </label>
                                <div className="rtsp-input-wrap">
                                    <input
                                        type={revealUrl ? 'text' : 'password'}
                                        placeholder="rtsp://user:pass@host:554/stream"
                                        value={form.stream_url || ''}
                                        onChange={e => setForm(f => ({ ...f, stream_url: e.target.value }))}
                                    />
                                    <button type="button" className="icon-btn" title={revealUrl ? t('camera.hideUrl') : t('camera.revealUrl')} onClick={() => setRevealUrl(v => !v)}>
                                        {revealUrl ? <EyeOff size={15} /> : <Eye size={15} />}
                                    </button>
                                </div>
                            </div>

                            <div className="form-group">
                                <label>{t('camera.fStreamKey')}</label>
                                <input
                                    placeholder={t('camera.streamKeyPh')}
                                    value={form.stream_key || ''}
                                    onChange={e => setForm(f => ({ ...f, stream_key: e.target.value }))}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('camera.fProtocol')}</label>
                                <select
                                    value={form.stream_protocol || 'webrtc'}
                                    onChange={e => setForm(f => ({ ...f, stream_protocol: e.target.value as StreamProtocol }))}
                                >
                                    {PROTOCOLS.map(p => (
                                        <option key={p} value={p}>{p.toUpperCase()}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="form-group full-width">
                                <label>{t('camera.zoneLabel')}</label>
                                <div className="zone-picker-row">
                                    <select value={form.zone_id || ''} onChange={e => setForm(f => ({ ...f, zone_id: e.target.value || null }))}>
                                        <option value="">-- {t('detail.unassigned')} --</option>
                                        {cameraZones.map(z => (
                                            <option key={z.id} value={z.id}>
                                                {localizedName(z, i18n.language)} ({z.code})
                                            </option>
                                        ))}
                                    </select>
                                    <button type="button" className="secondary-btn flex-center" onClick={openZoneModal}>
                                        <Plus size={14} /> {t('camera.zoneNew')}
                                    </button>
                                </div>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.displayOrder')}</label>
                                <input
                                    type="number"
                                    value={form.display_order ?? 0}
                                    onChange={e => setForm(f => ({ ...f, display_order: e.target.value as any }))}
                                />
                            </div>

                            <div className="form-group checkbox-group full-width">
                                <input
                                    type="checkbox"
                                    id="camera-active"
                                    checked={form.is_active ?? true}
                                    onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))}
                                />
                                <label htmlFor="camera-active">{t('camera.fActive')}</label>
                            </div>
                        </div>

                        <div className="modal-actions">
                            <button onClick={() => setModalOpen(false)} disabled={saving}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={handleSave} disabled={saving}>
                                {saving ? <Loader2 className="spinner" size={14} /> : null}
                                {saving ? t('auto.saving') : t('btn.save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Independent camera-zone creation modal (layers over the camera form) */}
            {zoneModalOpen && (
                <div className="modal-overlay" onClick={() => !savingZone && setZoneModalOpen(false)}>
                    <div className="modal-content panel" onClick={e => e.stopPropagation()}>
                        <h3>{t('camera.newZoneTitle')}</h3>
                        <div className="form-group">
                            <label>{t('detail.zoneNameInternal')}</label>
                            <input
                                autoFocus
                                value={zoneForm.name || ''}
                                onChange={e => {
                                    const val = e.target.value;
                                    setZoneForm(z => ({ ...z, name: val, code: slug(val) }));
                                }}
                            />
                        </div>
                        <div className="form-group">
                            <label>{t('detail.zoneCode')}</label>
                            <input maxLength={CODE_MAX_LENGTH} value={zoneForm.code || ''} onChange={e => setZoneForm(z => ({ ...z, code: e.target.value }))} />
                        </div>
                        <div className="form-group">
                            <label>{t('detail.displayNamesJson')}</label>
                            <textarea
                                rows={4}
                                value={zoneForm.displayNamesStr ?? ''}
                                onChange={e => setZoneForm(z => ({ ...z, displayNamesStr: e.target.value }))}
                            />
                        </div>
                        <p className="zone-hint">{t('camera.zoneNewHint')}</p>
                        <div className="modal-actions">
                            <button onClick={() => setZoneModalOpen(false)} disabled={savingZone}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={handleSaveZone} disabled={savingZone}>
                                {savingZone ? <Loader2 className="spinner" size={14} /> : null}
                                {savingZone ? t('auto.saving') : t('camera.zoneCreateBtn')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
