import { useEffect, useState, useRef, useLayoutEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Plus, Edit2, Trash2, Activity, Power, LayoutGrid, Settings2, Zap, Layers, Video, Sigma, AlertTriangle, Lock, SlidersHorizontal, ChevronRight, Download, RefreshCw, Boxes } from 'lucide-react';
import YAML from 'yaml';
import { Farm, Zone, Device, Register, RegisterInUseByVirtualSensors, BlockerItem, DeleteConflict } from '../../types';
import { farmsApi, zonesApi, devicesApi, registersApi, ApiError } from '../../api/services';
import { useSession } from '../../auth/session';
import { displayNamesToText, emptyDisplayNamesText, parseDisplayNamesText } from '../../utils/displayNames';
import { CODE_MAX_LENGTH, codeFollowsName, slugifyCode } from '../../utils/code';
import AutomationsTab from './components/AutomationsTab';
import PresetsPanel from './components/PresetsPanel';
import VirtualSensorsPanel from './components/VirtualSensorsPanel';
import AnalyticsTab from './components/AnalyticsTab';
import CamerasTab from './components/CamerasTab';
import ControlPanel from './components/ControlPanel';
import './FarmDetail.css';

// Member-facing Dashboard deployment; per-stage via env (Vite only exposes VITE_* vars).
const DASHBOARD_URL: string = import.meta.env.VITE_DASHBOARD_URL || '';

// Values of the device group <select>. Existing codes carry a prefix so that no
// stored code — the BE accepts any string — can collide with the two sentinels.
const GROUP_NONE = '';
const GROUP_NEW = 'new';
const GROUP_CODE_OPTION = 'code:';

export default function FarmDetail() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { t, i18n } = useTranslation();
    // Farm configuration (zones, devices, registers, cameras) is written by the
    // farm's admins and super admins only; everyone else gets the read-only view.
    const { canAdminFarm } = useSession();
    const canConfigure = !!id && canAdminFarm(id);

    const [activeTab, setActiveTab] = useState<'config' | 'automations' | 'presets' | 'virtualSensors' | 'analytics' | 'cameras' | 'control'>('config');

    const [farm, setFarm] = useState<Farm | null>(null);
    const [zones, setZones] = useState<Zone[]>([]);
    const [devices, setDevices] = useState<Device[]>([]);
    const [registers, setRegisters] = useState<Record<string, Register[]>>({});
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    // Config tab is view-only by default; editing must be unlocked through the notice modal.
    const [configEditMode, setConfigEditMode] = useState(false);
    const [editNoticeOpen, setEditNoticeOpen] = useState(false);
    const [postEditNoticeOpen, setPostEditNoticeOpen] = useState(false);

    // Re-lock the register map whenever the admin leaves the config tab.
    useEffect(() => {
        if (activeTab !== 'config') {
            setConfigEditMode(false);
            setEditNoticeOpen(false);
        }
    }, [activeTab]);

    // Interactive drill-down selection states
    const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

    // Modal states
    const [zoneModal, setZoneModal] = useState<{ isOpen: boolean, type: 'new' | 'edit', data: Partial<Zone> & { displayNamesStr?: string } }>({ isOpen: false, type: 'new', data: {} });
    // newGroupCodeStr: raw text of a group being typed in; defined only while the
    // group picker is on "New group…".
    const [deviceModal, setDeviceModal] = useState<{ isOpen: boolean, type: 'new' | 'edit', data: Partial<Device> & { displayNamesStr?: string, newGroupCodeStr?: string } }>({ isOpen: false, type: 'new', data: {} });
    const [registerModal, setRegisterModal] = useState<{ isOpen: boolean, type: 'new' | 'edit', data: Partial<Register> & { displayNamesStr?: string, valueMapStr?: string }, deviceId?: string }>({ isOpen: false, type: 'new', data: {} });
    // Delete refused with 409: the zone/device plus the dependents blocking it.
    const [deleteConflict, setDeleteConflict] = useState<{ kind: 'zone' | 'device', entity: Zone | Device, conflict: DeleteConflict } | null>(null);

    // Suggestions for the device group picker. Re-fetched on every open, which also
    // covers "refresh after save": a code appears with its first device and is gone
    // once the last one drops it.
    const [groupCodes, setGroupCodes] = useState<string[]>([]);
    useEffect(() => {
        if (!deviceModal.isOpen || !id) return;
        devicesApi.getGroupCodes(id)
            .then(setGroupCodes)
            .catch(err => {
                console.error('Failed to load device group codes', err);
                setGroupCodes([]);
            });
    }, [deviceModal.isOpen, id]);

    // SVG Connections State & Refs
    const svgRef = useRef<SVGSVGElement>(null);
    const coreRef = useRef<HTMLDivElement>(null);
    const zoneRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
    const deviceRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
    const registerRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});

    const [zoneConnections, setZoneConnections] = useState<{ id: string, startX: number, startY: number, endX: number, endY: number }[]>([]);
    const [deviceConnections, setDeviceConnections] = useState<{ id: string, zoneId: string, startX: number, startY: number, endX: number, endY: number }[]>([]);
    const [registerConnections, setRegisterConnections] = useState<{ id: string, deviceId: string, startX: number, startY: number, endX: number, endY: number }[]>([]);

    const updateConnections = () => {
        if (!svgRef.current || !coreRef.current) return;
        const svgRect = svgRef.current.getBoundingClientRect();
        const coreRect = coreRef.current.getBoundingClientRect();

        const coreStartX = coreRect.right - svgRect.left;
        const coreStartY = coreRect.top - svgRect.top + (coreRect.height / 2);

        // 1. Core to all Zones
        const activeZones = zones.map(z => ({ id: z.id })).concat(
            devices.some(d => !d.zone_id) ? [{ id: 'unassigned' }] : []
        );

        const zoneConns = activeZones.map(zone => {
            const el = zoneRefs.current[zone.id];
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            const endX = rect.left - svgRect.left;
            const endY = rect.top - svgRect.top + (rect.height / 2);
            return { id: zone.id, startX: coreStartX, startY: coreStartY, endX, endY };
        }).filter(Boolean) as any[];

        setZoneConnections(zoneConns);

        // 2. Selected Zone to its Devices
        const devConns: any[] = [];
        if (selectedZoneId) {
            const zoneEl = zoneRefs.current[selectedZoneId];
            if (zoneEl) {
                const zoneRect = zoneEl.getBoundingClientRect();
                const startX = zoneRect.right - svgRect.left;
                const startY = zoneRect.top - svgRect.top + (zoneRect.height / 2);

                const zoneDevs = devices.filter(d => selectedZoneId === 'unassigned' ? !d.zone_id : d.zone_id === selectedZoneId);
                zoneDevs.forEach(dev => {
                    const devEl = deviceRefs.current[dev.id];
                    if (devEl) {
                        const devRect = devEl.getBoundingClientRect();
                        const endX = devRect.left - svgRect.left;
                        const endY = devRect.top - svgRect.top + (devRect.height / 2);
                        devConns.push({ id: dev.id, zoneId: selectedZoneId, startX, startY, endX, endY });
                    }
                });
            }
        }
        setDeviceConnections(devConns);

        // 3. Selected Device to its Registers
        const regConns: any[] = [];
        if (selectedDeviceId) {
            const devEl = deviceRefs.current[selectedDeviceId];
            if (devEl) {
                const devRect = devEl.getBoundingClientRect();
                const startX = devRect.right - svgRect.left;
                const startY = devRect.top - svgRect.top + (devRect.height / 2);

                const devRegs = registers[selectedDeviceId] || [];
                devRegs.forEach(reg => {
                    const regEl = registerRefs.current[reg.id];
                    if (regEl) {
                        const regRect = regEl.getBoundingClientRect();
                        const endX = regRect.left - svgRect.left;
                        const endY = regRect.top - svgRect.top + (regRect.height / 2);
                        regConns.push({ id: reg.id, deviceId: selectedDeviceId, startX, startY, endX, endY });
                    }
                });
            }
        }
        setRegisterConnections(regConns);
    };

    useLayoutEffect(() => {
        const timer = setTimeout(updateConnections, 100);

        // Listen to window resize and generic scroll
        window.addEventListener('resize', updateConnections);

        // Listen to container scroll specifically
        const canvas = document.querySelector('.blueprint-canvas');
        if (canvas) {
            canvas.addEventListener('scroll', updateConnections);
        }

        return () => {
            clearTimeout(timer);
            window.removeEventListener('resize', updateConnections);
            if (canvas) {
                canvas.removeEventListener('scroll', updateConnections);
            }
        };
    }, [zones, devices, registers, farm, selectedZoneId, selectedDeviceId]);

    useEffect(() => {
        if (id) loadData();
    }, [id]);

    const loadData = async () => {
        setLoading(true);
        if (!id) {
            setLoading(false);
            return;
        }

        try {
            const f = await farmsApi.getById(id);
            if (!f) {
                navigate('/farms');
                return;
            }
            setFarm(f);

            // Fetch zones
            const zs = await zonesApi.getByFarm(id);
            zs.sort((a, b) => a.display_order - b.display_order);
            setZones(zs);

            const devs = await devicesApi.getByFarm(id);
            setDevices(devs);


            // Set dynamic selections: keep current if still existing, otherwise auto-select first.
            // The config tab is modbus-only, so camera-zones (default_unit_id == null) are excluded here.
            const modbusZs = zs.filter(z => z.default_unit_id != null);
            let activeZoneId = selectedZoneId;
            const exists = activeZoneId && (activeZoneId === 'unassigned' || modbusZs.some(z => z.id === activeZoneId));
            if (!exists) {
                if (modbusZs.length > 0) activeZoneId = modbusZs[0].id;
                else if (devs.some(d => !d.zone_id)) activeZoneId = 'unassigned';
                else activeZoneId = null;
            }
            setSelectedZoneId(activeZoneId);

            if (activeZoneId) {
                const zoneDevs = devs.filter(d => activeZoneId === 'unassigned' ? !d.zone_id : d.zone_id === activeZoneId);
                setSelectedDeviceId(prev => {
                    const devExists = prev && zoneDevs.some(d => d.id === prev);
                    if (devExists) return prev;
                    return zoneDevs.length > 0 ? zoneDevs[0].id : null;
                });
            } else {
                setSelectedDeviceId(null);
            }

            // Load registers map only for the devices in the active zone (in parallel)
            const regsMap: Record<string, Register[]> = {};
            if (activeZoneId) {
                const zoneDevs = devs.filter(d => activeZoneId === 'unassigned' ? !d.zone_id : d.zone_id === activeZoneId);
                try {
                    const results = await Promise.all(
                        zoneDevs.map(d => registersApi.getByDevice(d.id))
                    );
                    zoneDevs.forEach((d, idx) => {
                        regsMap[d.id] = results[idx];
                    });
                } catch (error) {
                    console.error("Failed to load registers for active zone devices", error);
                }
            }
            setRegisters(regsMap);
        } catch (err: any) {
            console.error('Failed to load farm details:', err);
            alert(t('farms.loadFailed', { error: err?.message || 'Unknown error' }));
            navigate('/farms');
        } finally {
            setLoading(false);
        }
    };

    // Lightweight zones-only refresh (keeps current drill-down selection intact).
    // Used after the Cameras tab creates a camera-zone via the shared /zones API.
    const reloadZones = async () => {
        if (!id) return;
        const zs = await zonesApi.getByFarm(id);
        zs.sort((a, b) => a.display_order - b.display_order);
        setZones(zs);
    };

    // Selection click handlers
    const handleZoneClick = async (zoneId: string) => {
        setSelectedZoneId(zoneId);
        const zoneDevs = devices.filter(d => zoneId === 'unassigned' ? !d.zone_id : d.zone_id === zoneId);
        if (zoneDevs.length > 0) {
            setSelectedDeviceId(zoneDevs[0].id);
        } else {
            setSelectedDeviceId(null);
        }

        // Fetch registers for the newly selected zone's devices if not already loaded!
        const devicesToFetch = zoneDevs.filter(d => !registers[d.id]);
        if (devicesToFetch.length > 0) {
            try {
                const results = await Promise.all(
                    devicesToFetch.map(d => registersApi.getByDevice(d.id))
                );
                setRegisters(prev => {
                    const updated = { ...prev };
                    devicesToFetch.forEach((d, idx) => {
                        updated[d.id] = results[idx];
                    });
                    return updated;
                });
            } catch (error) {
                console.error("Failed to load registers for zone devices", error);
            }
        }
    };

    const handleDeviceClick = (deviceId: string) => {
        setSelectedDeviceId(deviceId);
    };

    // ZONE CRUD
    const saveZone = async () => {
        if (!id) return;
        const processedData = {
            ...zoneModal.data,
            default_unit_id: zoneModal.data.default_unit_id !== undefined && String(zoneModal.data.default_unit_id) !== '' ? Number(zoneModal.data.default_unit_id) : 1,
            display_order: zoneModal.data.display_order !== undefined && String(zoneModal.data.display_order) !== '' ? Number(zoneModal.data.display_order) : 1,
        };

        if (processedData.displayNamesStr !== undefined) {
            // Blank entries of the pre-filled scaffold are dropped, so an untouched
            // { "en": "", "ko": "" } clears the field instead of storing empty labels.
            const dn = parseDisplayNamesText(processedData.displayNamesStr);
            if (!dn.ok) {
                alert(t('detail.invalidJson'));
                return;
            }
            processedData.display_names = dn.value;
            delete processedData.displayNamesStr;
        }

        try {
            if (zoneModal.type === 'new') {
                await zonesApi.create({ ...processedData, farm_id: id, is_active: true } as Omit<Zone, 'id' | 'created_at'>);
            } else {
                await zonesApi.update(processedData.id!, processedData as Zone);
            }
        } catch (err) {
            alert(t('detail.saveFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
            return;
        }
        setZoneModal({ ...zoneModal, isOpen: false });
        loadData();
    };

    // Zone and device deletes share one contract: cascade-or-nothing, answering
    // 409 with a report of every dependent when other data still needs the entity.
    // The server deletes nothing on 409, so re-running this as the conflict
    // dialog's "retry" action is safe.
    const attemptDelete = async (kind: 'zone' | 'device', entity: Zone | Device) => {
        try {
            if (kind === 'zone') await zonesApi.delete(entity.id);
            else await devicesApi.delete(entity.id);
            setDeleteConflict(null);
            loadData();
        } catch (err: any) {
            if (err instanceof ApiError && err.status === 409) {
                const detail = err.detail as DeleteConflict | undefined;
                if (detail?.blockers) {
                    setDeleteConflict({ kind, entity, conflict: detail });
                    return;
                }
            }
            alert(t('detail.deleteFailed', { error: err?.message || 'Unknown error' }));
        }
    };

    const deleteZone = (zone: Zone) => {
        if (window.confirm(t('detail.confirmDeleteZone'))) attemptDelete('zone', zone);
    };

    // DEVICE CRUD
    const saveDevice = async () => {
        if (!id) return;
        const processedData = {
            ...deviceModal.data,
            unit_id: deviceModal.data.unit_id !== undefined && String(deviceModal.data.unit_id) !== '' ? Number(deviceModal.data.unit_id) : 1,
            display_order: deviceModal.data.display_order !== undefined && String(deviceModal.data.display_order) !== '' ? Number(deviceModal.data.display_order) : 1,
            zone_id: deviceModal.data.zone_id || null,
            // "" is a 422 — no group is always sent as null.
            group_code: deviceModal.data.group_code || null,
        };

        if (processedData.newGroupCodeStr !== undefined) {
            // The BE compares codes verbatim, so a typed group is slugged like every
            // other code: "Thermal Curtain" and "thermal_curtain" must be one group.
            const code = slugifyCode(processedData.newGroupCodeStr);
            if (!code) {
                alert(t('detail.groupCodeInvalid'));
                return;
            }
            processedData.group_code = code;
            delete processedData.newGroupCodeStr;
        }

        if (processedData.displayNamesStr !== undefined) {
            // Blank entries of the pre-filled scaffold are dropped, so an untouched
            // { "en": "", "ko": "" } clears the field instead of storing empty labels.
            const dn = parseDisplayNamesText(processedData.displayNamesStr);
            if (!dn.ok) {
                alert(t('detail.invalidJson'));
                return;
            }
            processedData.display_names = dn.value;
            delete processedData.displayNamesStr;
        }
        try {
            if (deviceModal.type === 'new') {
                await devicesApi.create({ ...processedData, farm_id: id } as Omit<Device, 'id' | 'created_at'>);
            } else {
                await devicesApi.update(processedData.id!, processedData as Device);
            }
        } catch (err) {
            alert(t('detail.saveFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
            return;
        }
        setDeviceModal({ ...deviceModal, isOpen: false });
        loadData();
    };

    const deleteDevice = (device: Device) => {
        if (window.confirm(t('detail.confirmDeleteDevice'))) attemptDelete('device', device);
    };

    // REGISTER CRUD
    const saveRegister = async () => {
        if (!registerModal.deviceId) return;

        const processedData = {
            ...registerModal.data,
            address: registerModal.data.address !== undefined && String(registerModal.data.address) !== '' ? Number(registerModal.data.address) : 0,
            bit_start: registerModal.data.bit_start !== undefined && String(registerModal.data.bit_start) !== '' ? Number(registerModal.data.bit_start) : 0,
            bit_end: registerModal.data.bit_end !== undefined && String(registerModal.data.bit_end) !== '' ? Number(registerModal.data.bit_end) : 15,
            scale_factor: registerModal.data.scale_factor !== undefined && String(registerModal.data.scale_factor) !== '' ? Number(registerModal.data.scale_factor) : 1,
            min_value: registerModal.data.min_value !== undefined && String(registerModal.data.min_value) !== '' ? Number(registerModal.data.min_value) : 0,
            max_value: registerModal.data.max_value !== undefined && String(registerModal.data.max_value) !== '' ? Number(registerModal.data.max_value) : 100,
        };

        if (processedData.displayNamesStr !== undefined) {
            // Blank entries of the pre-filled scaffold are dropped, so an untouched
            // { "en": "", "ko": "" } clears the field instead of storing empty labels.
            const dn = parseDisplayNamesText(processedData.displayNamesStr);
            if (!dn.ok) {
                alert(t('detail.invalidJson'));
                return;
            }
            processedData.display_names = dn.value;
            delete processedData.displayNamesStr;
        }

        if (processedData.valueMapStr !== undefined) {
            // Optional names for enumerated values, e.g. {"1": "Reboot", "2": "Rebooting"}.
            // The Control tab uses them to offer named actions instead of bare numbers.
            const text = processedData.valueMapStr.trim();
            delete processedData.valueMapStr;
            if (!text) {
                processedData.value_map = null;
            } else {
                try {
                    const parsed = JSON.parse(text);
                    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
                    processedData.value_map = Object.fromEntries(
                        Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)])
                    );
                } catch {
                    alert(t('detail.invalidJson'));
                    return;
                }
            }
        }

        try {
            if (registerModal.type === 'new') {
                const data: Omit<Register, 'id' | 'created_at'> = {
                    ...processedData,
                    device_id: registerModal.deviceId,
                    code: processedData.code || '',
                    unit: processedData.unit || '',
                    writable: processedData.writable ?? false,
                    data_type: processedData.data_type || 'FLOAT',
                    role: processedData.role || 'value',
                    is_signed: processedData.is_signed ?? false,
                    is_active: processedData.is_active ?? true
                } as Omit<Register, 'id' | 'created_at'>;
                await registersApi.create(data);
            } else {
                await registersApi.update(processedData.id!, processedData as Register);
            }
        } catch (err) {
            alert(t('detail.saveFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
            return;
        }
        setRegisterModal({ ...registerModal, isOpen: false, data: {} });
        loadData();
    };

    const deleteRegister = async (regId: string) => {
        if (!window.confirm(t('detail.confirmDeleteRegister'))) return;
        try {
            await registersApi.delete(regId);
            loadData();
        } catch (err: any) {
            // A register that still feeds a virtual sensor is refused with 409 and the
            // list of aggregates holding it — name them so the fix is obvious.
            if (err instanceof ApiError && err.status === 409) {
                const detail = err.detail as RegisterInUseByVirtualSensors | undefined;
                const codes = (detail?.virtual_sensors || []).map(v => v.code).filter(Boolean);
                alert(codes.length
                    ? t('detail.registerInUseByVs', { list: codes.join(', ') })
                    : t('detail.registerInUse', { error: err.message }));
                return;
            }
            alert(t('detail.deleteRegisterFailed', { error: err?.message || 'Unknown error' }));
        }
    };

    const handleExport = async () => {
        if (!id || !farm) return;
        setExporting(true);
        try {
            const data = await farmsApi.exportConfig(id);
            const yamlStr = YAML.stringify(data);
            const blob = new Blob([yamlStr], { type: 'text/yaml' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `farm_config_${id}.yaml`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Failed to export config', error);
            alert(`Failed to export configuration: ${error instanceof Error ? error.message : 'Unknown error'}`);
        } finally {
            setExporting(false);
        }
    };

    const toggleRegisterActive = async (reg: Register) => {
        try {
            await registersApi.update(reg.id, { ...reg, is_active: !reg.is_active });
        } catch (err) {
            alert(t('detail.saveFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
            return;
        }
        loadData();
    };

    if (loading) return <div className="loading">{t('detail.loadingBlueprint')}</div>;
    if (!farm) return null;

    // Config tab is modbus-only: hide camera-zones (default_unit_id == null) from the
    // blueprint and the device zone picker. They are managed in the Cameras tab instead.
    const modbusZones = zones.filter(z => z.default_unit_id != null);

    const currentZoneDevices = selectedZoneId
        ? devices.filter(d => selectedZoneId === 'unassigned' ? !d.zone_id : d.zone_id === selectedZoneId)
        : [];

    const currentDeviceRegisters = selectedDeviceId
        ? registers[selectedDeviceId] || []
        : [];

    // group_code → every device carrying it, farm-wide. The blueprint shows one zone at
    // a time, so the group tag on a device card is the only place a cross-zone group shows.
    const groupMembers = devices.reduce<Record<string, Device[]>>((acc, d) => {
        if (d.group_code) acc[d.group_code] = [...(acc[d.group_code] || []), d];
        return acc;
    }, {});
    const groupTagTitle = (code: string) => {
        const members = groupMembers[code] || [];
        const zoneLabels = [...new Set(members.map(m => {
            const zone = zones.find(z => z.id === m.zone_id);
            return zone ? zone.name || zone.code : t('detail.unassigned');
        }))];
        return t('detail.groupTagTip', { code, count: members.length, zones: zoneLabels.join(', ') });
    };

    // Device form group picker. The device's own code is kept in the list so it still
    // shows while the suggestions load.
    const groupOptions = [...new Set([...groupCodes, ...(deviceModal.data.group_code ? [deviceModal.data.group_code] : [])])].sort();
    const groupSelectValue = deviceModal.data.newGroupCodeStr !== undefined
        ? GROUP_NEW
        : deviceModal.data.group_code ? GROUP_CODE_OPTION + deviceModal.data.group_code : GROUP_NONE;
    const newGroupCode = slugifyCode(deviceModal.data.newGroupCodeStr || '');

    return (
        <div className="farm-detail-container">
            {/* Left Sidebar Panel */}
            <div className="farm-detail-sidebar">
                <div className="sidebar-header">
                    <div className="sidebar-header-top">
                        <button className="back-btn-simple" onClick={() => navigate('/farms')}>
                            <ArrowLeft size={16} />
                        </button>
                        <div className="farm-title-info">
                            <span className="breadcrumb">{t('nav.farms').toUpperCase()} / {farm.code}</span>
                            <h2>
                                <LayoutGrid size={18} style={{ marginRight: '4px' }} />
                                {farm.name}
                            </h2>
                            <span className="status-badge healthy" style={{ marginTop: '4px' }}>
                                <span className="dot"></span> {t('nav.statusHealthy')}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Metrics list */}
                <div className="sidebar-metrics">
                    <div className="metric-row">
                        <span className="label">FARM ID</span>
                        <span className="value" style={{ fontFamily: 'monospace', fontSize: '0.82em' }}>{farm.id}</span>
                    </div>
                    <div className="metric-row">
                        <span className="label">{t('detail.region')}</span>
                        <span className="value">{farm.location}</span>
                    </div>
                    <div className="metric-row">
                        <span className="label">{t('detail.zones').toUpperCase()}</span>
                        <span className="value">{zones.length}</span>
                    </div>
                    <div className="metric-row">
                        <span className="label">{t('detail.devices').toUpperCase()}</span>
                        <span className="value">{devices.length}</span>
                    </div>
                    <div className="metric-row">
                        <span className="label">{t('detail.users')}</span>
                        <span className="value">6</span>
                    </div>
                    <div className="metric-row">
                        <span className="label">{t('detail.uptime')}</span>
                        <span className="value">99.4%</span>
                    </div>
                    <div className="metric-row alert">
                        <span className="label">{t('detail.alerts')}</span>
                        <span className="value">1</span>
                    </div>
                </div>

                {/* Vertical Navigation Tabs */}
                <div className="sidebar-tabs">
                    <button className={`sidebar-tab-btn ${activeTab === 'config' ? 'active' : ''}`} onClick={() => setActiveTab('config')}>
                        <Settings2 size={16} /> {t('detail.tabConfig')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'automations' ? 'active' : ''}`} onClick={() => setActiveTab('automations')}>
                        <Zap size={16} /> {t('detail.tabAutomations')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'presets' ? 'active' : ''}`} onClick={() => setActiveTab('presets')}>
                        <Layers size={16} /> {t('detail.tabPresets')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'virtualSensors' ? 'active' : ''}`} onClick={() => setActiveTab('virtualSensors')}>
                        <Sigma size={16} /> {t('detail.tabVirtualSensors')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'cameras' ? 'active' : ''}`} onClick={() => setActiveTab('cameras')}>
                        <Video size={16} /> {t('detail.tabCameras')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'control' ? 'active' : ''}`} onClick={() => setActiveTab('control')}>
                        <SlidersHorizontal size={16} /> {t('detail.tabControl')}
                    </button>
                    <button className={`sidebar-tab-btn ${activeTab === 'analytics' ? 'active' : ''}`} onClick={() => setActiveTab('analytics')}>
                        <Activity size={16} /> {t('detail.tabAnalytics')}
                    </button>
                </div>

                {/* Sidebar Actions stacked at bottom */}
                <div className="sidebar-actions">
                    <div className="agent-toggle">
                        <span>{t('detail.agent')}</span>
                        <span className="toggle on"><span className="knob"></span></span>
                    </div>
                    <button className="impersonate-btn">{t('detail.impersonate')}</button>
                    <button
                        className="open-dash-btn"
                        disabled={!DASHBOARD_URL}
                        title={DASHBOARD_URL || t('detail.dashboardNotConfigured')}
                        onClick={() => DASHBOARD_URL && window.open(DASHBOARD_URL, '_blank', 'noopener')}
                    >
                        {t('detail.openDashboard')}
                    </button>
                </div>
            </div>

            {/* Right Content Panel */}
            <div className="farm-detail-content">
                <div className="tab-content-container">

                    {activeTab === 'config' && (
                        <>
                            <div className="config-tab-header">
                                <div className="config-header-top">
                                    <div className="config-header-text">
                                        <h3>
                                            {t('detail.configTitle')}
                                            {configEditMode ? (
                                                <span className="config-mode-badge editing"><Edit2 size={10} /> {t('detail.configEditing')}</span>
                                            ) : (
                                                <span className="config-mode-badge view"><Lock size={10} /> {t('detail.configViewOnly')}</span>
                                            )}
                                        </h3>
                                        <p>{t('detail.configDesc')}</p>
                                    </div>
                                    <div className="config-header-actions">
                                        {configEditMode ? (
                                            <button
                                                className="edit-toggle-btn active flex-center"
                                                onClick={() => {
                                                    setConfigEditMode(false);
                                                    setPostEditNoticeOpen(true);
                                                }}
                                            >
                                                <Lock size={13} /> {t('detail.configDoneBtn')}
                                            </button>
                                        ) : canConfigure && (
                                            <button
                                                className="edit-toggle-btn flex-center"
                                                onClick={() => setEditNoticeOpen(true)}
                                            >
                                                <Edit2 size={13} /> {t('detail.configEditBtn')}
                                            </button>
                                        )}
                                        <button
                                            className="export-btn flex-center"
                                            onClick={handleExport}
                                            disabled={exporting}
                                        >
                                            {exporting ? t('btn.exporting') : 'Export Configuration'}
                                        </button>
                                    </div>
                                </div>
                                {configEditMode && (
                                    <div className="config-note">
                                        <AlertTriangle size={13} className="config-note-icon" />
                                        <span className="config-note-short">{t('detail.configNoteShort')}</span>
                                    </div>
                                )}
                            </div>
                            <div className="blueprint-canvas new-horizontal-layout">
                                <div className="canvas-inner">
                                    {/* Dynamic SVG Connections Overlay */}
                                    <svg ref={svgRef} className="connections-svg">
                                        {/* 1. Core to Zone Connections */}
                                        {zoneConnections.map(conn => {
                                            const isSelected = conn.id === selectedZoneId;
                                            const cp1X = conn.startX + (conn.endX - conn.startX) * 0.5;
                                            const cp1Y = conn.startY;
                                            const cp2X = conn.endX - (conn.endX - conn.startX) * 0.5;
                                            const cp2Y = conn.endY;
                                            const pathD = `M ${conn.startX},${conn.startY} C ${cp1X},${cp1Y} ${cp2X},${cp2Y} ${conn.endX},${conn.endY}`;

                                            const badgeX = conn.endX + 230 + 15;
                                            const badgeY = conn.endY;

                                            const deviceCount = conn.id === 'unassigned'
                                                ? devices.filter(d => !d.zone_id).length
                                                : devices.filter(d => d.zone_id === conn.id).length;

                                            const color = isSelected ? '#0ea5e9' : 'rgba(14, 165, 233, 0.4)';
                                            const strokeWidth = isSelected ? '2' : '1';

                                            return (
                                                <g key={`zone-conn-${conn.id}`}>
                                                    <path d={pathD} fill="none" stroke={color} strokeWidth={strokeWidth} strokeDasharray={isSelected ? undefined : '3,3'} />
                                                    <circle cx={conn.startX} cy={conn.startY} r={isSelected ? '3.5' : '2.5'} fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                    <circle cx={conn.endX} cy={conn.endY} r={isSelected ? '3.5' : '2.5'} fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                    {isSelected && (
                                                        <g transform={`rotate(-90 ${badgeX} ${badgeY})`}>
                                                            <rect x={badgeX - 38} y={badgeY - 10} width="76" height="20" rx="10" fill="#ffffff" stroke="#0ea5e9" strokeWidth="1" />
                                                            <text x={badgeX} y={badgeY + 1} fill="#0284c7" fontSize="9" fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" fontWeight="600">
                                                                {deviceCount} {deviceCount === 1 ? t('detail.device') : t('detail.devices_plural')}
                                                            </text>
                                                        </g>
                                                    )}
                                                </g>
                                            );
                                        })}

                                        {/* 2. Selected Zone to its Devices */}
                                        {deviceConnections.map(conn => {
                                            const isSelected = conn.id === selectedDeviceId;
                                            const startX = conn.startX + 28; // Start from right of 5 Devices badge
                                            const cp1X = startX + (conn.endX - startX) * 0.5;
                                            const cp1Y = conn.startY;
                                            const cp2X = conn.endX - (conn.endX - startX) * 0.5;
                                            const cp2Y = conn.endY;
                                            const pathD = `M ${startX},${conn.startY} C ${cp1X},${cp1Y} ${cp2X},${cp2Y} ${conn.endX},${conn.endY}`;

                                            const badgeX = conn.endX + 230 + 15;
                                            const badgeY = conn.endY;

                                            const regCount = registers[conn.id]?.length || 0;
                                            const color = isSelected ? '#0d9488' : 'rgba(13, 148, 136, 0.4)';
                                            const strokeWidth = isSelected ? '2' : '1';

                                            return (
                                                <g key={`dev-conn-${conn.id}`}>
                                                    <path d={pathD} fill="none" stroke={color} strokeWidth={strokeWidth} />
                                                    <circle cx={startX} cy={conn.startY} r={isSelected ? '3.5' : '2.5'} fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                    <circle cx={conn.endX} cy={conn.endY} r={isSelected ? '3.5' : '2.5'} fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                    {isSelected && (
                                                        <g transform={`rotate(-90 ${badgeX} ${badgeY})`}>
                                                            <rect x={badgeX - 42} y={badgeY - 10} width="84" height="20" rx="10" fill="#ffffff" stroke="#0d9488" strokeWidth="1" />
                                                            <text x={badgeX} y={badgeY + 1} fill="#0d9488" fontSize="9" fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" fontWeight="600">
                                                                {regCount} {regCount === 1 ? t('detail.register') : t('detail.registers_plural')}
                                                            </text>
                                                        </g>
                                                    )}
                                                </g>
                                            );
                                        })}

                                        {/* 3. Selected Device to its Registers */}
                                        {registerConnections.map(conn => {
                                            const startX = conn.startX + 28; // Start from right of 2 Registers badge
                                            const cp1X = startX + (conn.endX - startX) * 0.5;
                                            const cp1Y = conn.startY;
                                            const cp2X = conn.endX - (conn.endX - startX) * 0.5;
                                            const cp2Y = conn.endY;
                                            const pathD = `M ${startX},${conn.startY} C ${cp1X},${cp1Y} ${cp2X},${cp2Y} ${conn.endX},${conn.endY}`;

                                            const color = '#10b981';

                                            return (
                                                <g key={`reg-conn-${conn.id}`}>
                                                    <path d={pathD} fill="none" stroke={color} strokeWidth="1.5" />
                                                    <circle cx={startX} cy={conn.startY} r="3" fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                    <circle cx={conn.endX} cy={conn.endY} r="3" fill="#ffffff" stroke={color} strokeWidth="1.5" />
                                                </g>
                                            );
                                        })}
                                    </svg>

                                    {/* Column 1: Core - Fixed on left */}
                                    <div className="core-column">
                                        <div ref={coreRef} className="node farm-node active-glow">
                                            <Activity size={32} />
                                            <h3>{t('detail.core')}</h3>
                                            <p>{farm.name}</p>
                                        </div>
                                    </div>

                                    {/* Column 2: Zones */}
                                    <div className="zones-column">
                                        <div className="column-header-row">
                                            <h3 className="column-title">{t('detail.zones')}</h3>
                                            {configEditMode && (
                                                <button className="add-btn-small" onClick={() => setZoneModal({ isOpen: true, type: 'new', data: { is_active: true, display_order: zones.length + 1, default_unit_id: 1, displayNamesStr: emptyDisplayNamesText() } })}>
                                                    <Plus size={12} /> {t('btn.addZone')}
                                                </button>
                                            )}
                                        </div>
                                        {modbusZones.map((zone) => (
                                            <div
                                                key={zone.id}
                                                ref={el => zoneRefs.current[zone.id] = el}
                                                className={`node zone-node panel ${selectedZoneId === zone.id ? 'selected' : ''}`}
                                                onClick={() => handleZoneClick(zone.id)}
                                            >
                                                <div className="node-head">
                                                    <h4>{zone.display_names?.[i18n.language] || zone.display_names?.en || zone.display_names?.ko || zone.display_names?.vi || zone.name || zone.code}</h4>
                                                    {configEditMode && (
                                                        <div className="node-actions">
                                                            <button onClick={(e) => { e.stopPropagation(); setZoneModal({ isOpen: true, type: 'edit', data: { ...zone, displayNamesStr: displayNamesToText(zone.display_names) } }); }}><Edit2 size={12} /></button>
                                                            <button className="del" onClick={(e) => { e.stopPropagation(); deleteZone(zone); }}><Trash2 size={12} /></button>
                                                        </div>
                                                    )}
                                                </div>
                                                <p className="node-desc">{zone.description || t('detail.noDescription')}</p>
                                                <div className="zone-meta">
                                                    <span>{t('detail.unitId')}: {zone.default_unit_id ?? '—'}</span>
                                                    <span>{t('detail.order')}: {zone.display_order}</span>
                                                </div>
                                            </div>
                                        ))}

                                        {/* Unassigned Zone Option */}
                                        {devices.some(d => !d.zone_id) && (
                                            <div
                                                ref={el => zoneRefs.current['unassigned'] = el}
                                                className={`node zone-node panel unassigned-node ${selectedZoneId === 'unassigned' ? 'selected' : ''}`}
                                                onClick={() => handleZoneClick('unassigned')}
                                            >
                                                <div className="node-head">
                                                    <h4>{t('detail.unassigned')} <span className="zone-code">[SYSTEM]</span></h4>
                                                </div>
                                                <p className="node-desc">Devices not assigned to any specific zone.</p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Column 3: Devices */}
                                    <div className="devices-column">
                                        <div className="column-header-row">
                                            <h3 className="column-title">{t('detail.devices')}</h3>
                                            {configEditMode && selectedZoneId && selectedZoneId !== 'unassigned' && (
                                                <button className="add-btn-small" onClick={() => setDeviceModal({ isOpen: true, type: 'new', data: { is_active: true, device_kind: 'sensor', device_type: 'sensor_group', unit_id: zones.find(z => z.id === selectedZoneId)?.default_unit_id || 1, display_order: currentZoneDevices.length + 1, zone_id: selectedZoneId, displayNamesStr: emptyDisplayNamesText() } })}>
                                                    <Plus size={12} /> {t('btn.addDevice')}
                                                </button>
                                            )}
                                        </div>

                                        {!selectedZoneId ? (
                                            <div className="empty-column-placeholder">{t('detail.selectZone')}</div>
                                        ) : currentZoneDevices.length === 0 ? (
                                            <div className="empty-column-placeholder">{t('detail.noDevices')}</div>
                                        ) : (
                                            currentZoneDevices.map((dev) => (
                                                <div
                                                    key={dev.id}
                                                    ref={el => deviceRefs.current[dev.id] = el}
                                                    className={`node module-node panel ${selectedDeviceId === dev.id ? 'selected' : ''}`}
                                                    onClick={() => handleDeviceClick(dev.id)}
                                                >
                                                    <div className="node-head">
                                                        <h4>{dev.display_names?.[i18n.language] || dev.display_names?.en || dev.display_names?.ko || dev.display_names?.vi || dev.name || dev.code}</h4>
                                                        {configEditMode && (
                                                            <div className="node-actions">
                                                                <button onClick={(e) => { e.stopPropagation(); setDeviceModal({ isOpen: true, type: 'edit', data: { ...dev, displayNamesStr: displayNamesToText(dev.display_names) } }); }}><Edit2 size={12} /></button>
                                                                <button className="del" onClick={(e) => { e.stopPropagation(); deleteDevice(dev); }}><Trash2 size={12} /></button>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <p className="node-desc">{dev.description || t('detail.noDescription')}</p>
                                                    {dev.group_code && (
                                                        <span className="device-group-tag" title={groupTagTitle(dev.group_code)}>
                                                            <Boxes size={11} />
                                                            <span className="device-group-code">{dev.group_code}</span>
                                                            · {groupMembers[dev.group_code]?.length ?? 0}
                                                        </span>
                                                    )}
                                                    <div className="device-meta">
                                                        <span>{t('detail.unitId')}: {dev.unit_id}</span>
                                                        <span>{t('detail.kind')}: {dev.device_kind}</span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>

                                    {/* Column 4: Register Configs */}
                                    <div className="registers-column">
                                        <div className="column-header-row">
                                            <h3 className="column-title">{t('detail.registers')}</h3>
                                            {configEditMode && selectedDeviceId && (
                                                <button className="add-btn-small" onClick={() => setRegisterModal({ isOpen: true, type: 'new', data: { is_active: true, displayNamesStr: emptyDisplayNamesText() }, deviceId: selectedDeviceId })}>
                                                    <Plus size={12} /> {t('btn.addRegister')}
                                                </button>
                                            )}
                                        </div>

                                        {!selectedDeviceId ? (
                                            <div className="empty-column-placeholder">{t('detail.selectDevice')}</div>
                                        ) : currentDeviceRegisters.length === 0 ? (
                                            <div className="empty-column-placeholder">{t('detail.noRegisters')}</div>
                                        ) : (
                                            currentDeviceRegisters.map((reg) => (
                                                <div
                                                    key={reg.id}
                                                    ref={el => registerRefs.current[reg.id] = el}
                                                    className={`node register-node compact panel ${!reg.is_active ? 'deactivated' : ''}`}
                                                    onDoubleClick={configEditMode ? () => setRegisterModal({ isOpen: true, type: 'edit', data: { ...reg, displayNamesStr: displayNamesToText(reg.display_names), valueMapStr: reg.value_map ? JSON.stringify(reg.value_map, null, 2) : '' }, deviceId: selectedDeviceId }) : undefined}
                                                >
                                                    <div className="node-head">
                                                        <h5>{reg.code} <span className="reg-addr">0x{reg.address.toString(16).toUpperCase()}</span></h5>
                                                        {configEditMode && (
                                                            <div className="node-actions hidden-actions">
                                                                <button onClick={(e) => { e.stopPropagation(); toggleRegisterActive(reg); }} className={!reg.is_active ? 'deactivated-btn' : ''} title={reg.is_active ? "Activate" : "Deactivate"}><Power size={12} /></button>
                                                                <button onClick={(e) => { e.stopPropagation(); setRegisterModal({ isOpen: true, type: 'edit', data: { ...reg, displayNamesStr: displayNamesToText(reg.display_names), valueMapStr: reg.value_map ? JSON.stringify(reg.value_map, null, 2) : '' }, deviceId: selectedDeviceId }); }}><Edit2 size={12} /></button>
                                                                <button className="del" onClick={(e) => { e.stopPropagation(); deleteRegister(reg.id); }}><Trash2 size={12} /></button>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <p className="node-desc">{reg.display_names?.[i18n.language] || reg.display_names?.en || reg.display_names?.ko || reg.display_names?.vi || reg.code}</p>
                                                    <div className="reg-meta">
                                                        <span>{reg.description || reg.role}</span>
                                                        <span>[{reg.data_type}]</span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            </div>
                        </>
                    )}

                    {activeTab === 'automations' && <AutomationsTab farmId={id!} />}

                    {activeTab === 'presets' && <PresetsPanel farmId={id!} />}

                    {activeTab === 'virtualSensors' && <VirtualSensorsPanel farmId={id!} />}

                    {activeTab === 'cameras' && <CamerasTab farmId={id!} zones={zones} onZonesChanged={reloadZones} canEdit={canConfigure} />}

                    {activeTab === 'control' && <ControlPanel farmId={id!} />}

                    {activeTab === 'analytics' && <AnalyticsTab />}
                </div>
            </div>

            {/* Edit-unlock notice for the register-map config tab */}
            {editNoticeOpen && (
                <div className="modal-overlay">
                    <div className="modal-content panel config-notice-modal">
                        <div className="config-notice-head">
                            <span className="config-notice-icon"><AlertTriangle size={18} /></span>
                            <h3>{t('detail.configNoticeTitle')}</h3>
                        </div>
                        <div className="config-notice-body">
                            <p><strong>{t('detail.configNoteDiffL')}</strong> — {t('detail.configNoteDiff')}</p>
                            <p><strong>{t('detail.configNoteWhyL')}</strong> — {t('detail.configNoteWhy')}</p>
                            <p><strong>{t('detail.configNoteRiskL')}</strong> — {t('detail.configNoteRisk')}</p>
                            <p><strong>{t('detail.configNoteHowL')}</strong> — {t('detail.configNoteHow')}</p>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setEditNoticeOpen(false)}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={() => { setEditNoticeOpen(false); setConfigEditMode(true); }}>
                                {t('detail.configNoticeConfirm')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Post-edit notice for the register-map config tab */}
            {postEditNoticeOpen && (
                <div className="modal-overlay">
                    <div className="modal-content panel config-notice-modal">
                        <div className="config-notice-head">
                            <span className="config-notice-icon info"><RefreshCw size={18} /></span>
                            <h3>{t('detail.configPostEditTitle')}</h3>
                        </div>
                        <div className="config-notice-body">
                            <p>{t('detail.configPostEditDesc')}</p>
                            <div className="config-post-notice-box">
                                <p><strong>1. {t('detail.configPostEditStep1Title')}</strong> — {t('detail.configPostEditStep1Desc')}</p>
                                <p><strong>2. {t('detail.configPostEditStep2Title')}</strong> — {t('detail.configPostEditStep2Desc')}</p>
                            </div>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setPostEditNoticeOpen(false)}>{t('detail.configPostEditCloseBtn')}</button>
                            <button
                                className="primary flex-center"
                                onClick={async () => {
                                    await handleExport();
                                    setPostEditNoticeOpen(false);
                                }}
                                disabled={exporting}
                            >
                                <Download size={14} style={{ marginRight: '6px' }} />
                                {exporting ? t('btn.exporting') : t('detail.configPostEditExportBtn')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Zone Modal */}
            {zoneModal.isOpen && (
                <div className="modal-overlay">
                    <div className="modal-content panel">
                        <h3>{zoneModal.type === 'new' ? t('detail.newZone') : t('detail.editZone')}</h3>
                        <div className="modal-body">
                            <div className="form-group">
                                <label>{t('detail.zoneNameInternal')}</label>
                                <input value={zoneModal.data.name || ''} onChange={e => {
                                    const val = e.target.value;
                                    // Typing a name only fills the code in while creating, and only until the
                                    // admin writes one themselves — an existing code is an identity that
                                    // devices, automations and the edge all resolve against.
                                    const derive = zoneModal.type === 'new' && codeFollowsName(zoneModal.data.name, zoneModal.data.code);
                                    setZoneModal({ ...zoneModal, data: { ...zoneModal.data, name: val, code: derive ? slugifyCode(val) : zoneModal.data.code } });
                                }} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.zoneCode')}</label>
                                <input maxLength={CODE_MAX_LENGTH} value={zoneModal.data.code || ''} onChange={e => setZoneModal({ ...zoneModal, data: { ...zoneModal.data, code: e.target.value } })} />
                            </div>
                            <div className="form-group full-width">
                                <label>{t('detail.displayNamesJson')}</label>
                                <textarea rows={4} value={zoneModal.data.displayNamesStr ?? ''} onChange={e => setZoneModal({ ...zoneModal, data: { ...zoneModal.data, displayNamesStr: e.target.value } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.description')}</label>
                                <input value={zoneModal.data.description || ''} onChange={e => setZoneModal({ ...zoneModal, data: { ...zoneModal.data, description: e.target.value } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.defaultUnitId')}</label>
                                <input type="number" value={zoneModal.data.default_unit_id ?? 1} onChange={e => setZoneModal({ ...zoneModal, data: { ...zoneModal.data, default_unit_id: Number(e.target.value) } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.displayOrder')}</label>
                                <input type="number" value={zoneModal.data.display_order ?? 1} onChange={e => setZoneModal({ ...zoneModal, data: { ...zoneModal.data, display_order: Number(e.target.value) } })} />
                            </div>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setZoneModal({ ...zoneModal, isOpen: false })}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={saveZone}>{t('btn.save')}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Zone/device delete blocked (409): count every dependent and name the way out.
                Rendering is data-driven off the blockers payload: array categories are
                items the admin can clear (automations, virtual sensors, cameras) and get
                a retry; numeric categories are command-history rows, which can never be
                cleared from here — and retiring the entity instead is NOT offered, since
                an inactive zone/device is not honoured across the stack yet, so that
                road ends at the developers.

                A zone can hold hundreds of automations, so the groups only carry a count
                up front and keep the names behind a <details> that scrolls on its own —
                the admin needs "how much is in the way" first, the names only when they
                start clearing them. */}
            {deleteConflict && (() => {
                const { kind, entity, conflict } = deleteConflict;
                const entityLabel = entity.display_names?.[i18n.language] || entity.display_names?.en || entity.display_names?.ko || entity.display_names?.vi || entity.name || entity.code;
                const blockerLabels: Record<string, string> = {
                    automations: t('detail.blockerAutomations'),
                    virtual_sensors: t('detail.blockerVirtualSensors'),
                    cameras: t('detail.blockerCameras'),
                    command_history_rows: t('detail.blockerHistoryL'),
                };
                const label = (key: string) => blockerLabels[key] || key.replace(/_/g, ' ');
                const entries = Object.entries(conflict.blockers);
                const itemGroups = entries.filter((e): e is [string, BlockerItem[]] => Array.isArray(e[1]) && e[1].length > 0);
                const countGroups = entries.filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0);
                const hasHistory = countGroups.length > 0;
                return (
                    <div className="modal-overlay">
                        <div className="modal-content panel config-notice-modal">
                            <div className="config-notice-head">
                                <span className="config-notice-icon"><AlertTriangle size={18} /></span>
                                <h3>{t('detail.deleteConflictTitle', { name: entityLabel })}</h3>
                            </div>
                            <div className="config-notice-body">
                                <p>{t('detail.deleteConflictIntro')}</p>
                                <div className="blocker-groups">
                                    {itemGroups.map(([key, items]) => (
                                        <details key={key} className="blocker-group">
                                            <summary>
                                                <ChevronRight size={14} className="blocker-caret" />
                                                <span className="blocker-label">{label(key)}</span>
                                                <span className="blocker-count">{items.length}</span>
                                            </summary>
                                            <ul className="blocker-items">
                                                {items.map((item, idx) => (
                                                    <li key={item.id || idx}>{item.name || item.id}</li>
                                                ))}
                                            </ul>
                                        </details>
                                    ))}
                                    {countGroups.map(([key, rows]) => (
                                        <div key={key} className="blocker-group blocker-group-plain">
                                            <span className="blocker-label">{label(key)}</span>
                                            <span className="blocker-count" title={t('detail.blockerHistory', { rows })}>{rows}</span>
                                        </div>
                                    ))}
                                </div>
                                <p>{hasHistory ? t('detail.deleteConflictHistoryNote') : t('detail.deleteConflictFixable')}</p>
                            </div>
                            <div className="modal-actions">
                                <button onClick={() => setDeleteConflict(null)}>{t('btn.close')}</button>
                                {!hasHistory && (
                                    <button className="primary" onClick={() => attemptDelete(kind, entity)}>{t('detail.retryDelete')}</button>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Device Modal */}
            {deviceModal.isOpen && (
                <div className="modal-overlay">
                    <div className="modal-content panel">
                        <h3>{deviceModal.type === 'new' ? t('detail.newDevice') : t('detail.editDevice')}</h3>
                        <div className="modal-body">
                            <div className="form-group">
                                <label>{t('detail.deviceNameInternal')}</label>
                                <input value={deviceModal.data.name || ''} onChange={e => {
                                    const val = e.target.value;
                                    // Same rule as zones, and it matters more here: the device code is what
                                    // the gateway stamps on every telemetry payload, so renaming a device
                                    // must never move its code.
                                    const derive = deviceModal.type === 'new' && codeFollowsName(deviceModal.data.name, deviceModal.data.code);
                                    setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, name: val, code: derive ? slugifyCode(val) : deviceModal.data.code } });
                                }} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.deviceCode')}</label>
                                <input maxLength={CODE_MAX_LENGTH} value={deviceModal.data.code || ''} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, code: e.target.value } })} />
                            </div>
                            <div className="form-group full-width">
                                <label>{t('detail.displayNamesJson')}</label>
                                <textarea rows={4} value={deviceModal.data.displayNamesStr ?? ''} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, displayNamesStr: e.target.value } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.description')}</label>
                                <input value={deviceModal.data.description || ''} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, description: e.target.value } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.zone')}</label>
                                <select value={deviceModal.data.zone_id || ''} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, zone_id: e.target.value || null } })}>
                                    <option value="">-- {t('detail.unassigned')} --</option>
                                    {modbusZones.map(zone => (
                                        <option key={zone.id} value={zone.id}>{zone.name} ({zone.code})</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.groupCode')}</label>
                                <select value={groupSelectValue} onChange={e => {
                                    const val = e.target.value;
                                    setDeviceModal({
                                        ...deviceModal,
                                        data: val === GROUP_NEW
                                            ? { ...deviceModal.data, newGroupCodeStr: '' }
                                            : { ...deviceModal.data, group_code: val ? val.slice(GROUP_CODE_OPTION.length) : null, newGroupCodeStr: undefined }
                                    });
                                }}>
                                    <option value={GROUP_NONE}>-- {t('detail.noGroup')} --</option>
                                    {groupOptions.map(code => (
                                        <option key={code} value={GROUP_CODE_OPTION + code}>{code}</option>
                                    ))}
                                    <option value={GROUP_NEW}>+ {t('detail.newGroup')}</option>
                                </select>
                                {deviceModal.data.newGroupCodeStr !== undefined && (
                                    <>
                                        {/* Raw text is kept as typed and slugged on save: slugging per
                                            keystroke would eat the space between two words. */}
                                        <input
                                            className="group-code-input"
                                            autoFocus
                                            maxLength={CODE_MAX_LENGTH}
                                            placeholder={t('detail.groupCodePlaceholder')}
                                            value={deviceModal.data.newGroupCodeStr}
                                            onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, newGroupCodeStr: e.target.value } })}
                                        />
                                        {deviceModal.data.newGroupCodeStr.trim() && (newGroupCode ? (
                                            <span className="group-code-hint">
                                                {t('detail.groupCodeSavesAs')} <code>{newGroupCode}</code>
                                                {groupOptions.includes(newGroupCode) && <> · {t('detail.groupCodeExists')}</>}
                                            </span>
                                        ) : (
                                            <span className="group-code-hint warn">{t('detail.groupCodeInvalid')}</span>
                                        ))}
                                    </>
                                )}
                                <span className="group-code-hint">{t('detail.groupCodeHelp')}</span>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.deviceKind')}</label>
                                <select value={deviceModal.data.device_kind || 'sensor'} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, device_kind: e.target.value as any } })}>
                                    <option value="sensor">Sensor</option>
                                    <option value="actuator">Actuator</option>
                                    <option value="system">System</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.deviceType')}</label>
                                <select value={deviceModal.data.device_type || 'sensor'} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, device_type: e.target.value as any } })}>
                                    <option value="switch">Switch</option>
                                    <option value="open_close">Open/Close</option>
                                    <option value="sensor">Sensor</option>
                                    <option value="control_mode">Control Mode</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.unitId')}</label>
                                <input type="number" value={deviceModal.data.unit_id ?? 1} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, unit_id: Number(e.target.value) } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.displayOrder')}</label>
                                <input type="number" value={deviceModal.data.display_order ?? 1} onChange={e => setDeviceModal({ ...deviceModal, data: { ...deviceModal.data, display_order: Number(e.target.value) } })} />
                            </div>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setDeviceModal({ ...deviceModal, isOpen: false })}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={saveDevice}>{t('btn.save')}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Register Modal */}
            {registerModal.isOpen && (
                <div className="modal-overlay">
                    <div className="modal-content panel modal-large">
                        <h3>{registerModal.type === 'new' ? t('detail.newRegister') : t('detail.editRegister')}</h3>
                        <div className="form-grid modal-scroll">
                            <div className="form-group">
                                <label>{t('detail.code')}</label>
                                <input maxLength={CODE_MAX_LENGTH} value={registerModal.data.code || ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, code: e.target.value } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.addressBase10')}</label>
                                <input type="number" value={registerModal.data.address ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, address: e.target.value as any } })} />
                            </div>
                            <div className="form-group full-width">
                                <label>{t('detail.displayNamesJson')}</label>
                                <textarea rows={4} value={registerModal.data.displayNamesStr ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, displayNamesStr: e.target.value } })} />
                            </div>
                            <div className="form-group full-width">
                                <label>{t('detail.description')}</label>
                                <input value={registerModal.data.description || ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, description: e.target.value } })} />
                            </div>
                            <div className="form-group full-width">
                                <label>{t('detail.valueMapJson')}</label>
                                <textarea
                                    rows={3}
                                    placeholder={'{"1": "Reboot", "2": "Rebooting", "3": "Reboot complete", "4": "Error"}'}
                                    value={registerModal.data.valueMapStr ?? ''}
                                    onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, valueMapStr: e.target.value } })}
                                />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.bitStart')}</label>
                                <input type="number" value={registerModal.data.bit_start ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, bit_start: e.target.value as any } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.bitEnd')}</label>
                                <input type="number" value={registerModal.data.bit_end ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, bit_end: e.target.value as any } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.unit')}</label>
                                <select value={registerModal.data.unit || ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, unit: e.target.value } })}>
                                    <option value="">-- No Unit --</option>
                                    <option value="°C">°C (Celsius)</option>
                                    <option value="°F">°F (Fahrenheit)</option>
                                    <option value="%">% (Percentage)</option>
                                    <option value="ppm">ppm (Parts Per Million)</option>
                                    <option value="pH">pH</option>
                                    <option value="Lux">Lux</option>
                                    <option value="m/s">m/s (Meters per second)</option>
                                    <option value="mm/h">mm/h (Millimeters per hour)</option>
                                    <option value="W/m²">W/m² (Watts per square meter)</option>
                                    <option value="kPa">kPa (Kilopascals)</option>
                                    <option value="hPa">hPa (Hectopascals)</option>
                                    <option value="m³">m³ (Cubic meters)</option>
                                    <option value="L">L (Liters)</option>
                                    <option value="kg">kg (Kilograms)</option>
                                    <option value="g">g (Grams)</option>
                                    <option value="A">A (Amperes)</option>
                                    <option value="V">V (Volts)</option>
                                    <option value="W">W (Watts)</option>
                                    <option value="kWh">kWh (Kilowatt-hours)</option>
                                    <option value="Hz">Hz (Hertz)</option>
                                    <option value="µmol/m²/s">µmol/m²/s (Micro moles per square meter per second)</option>
                                    <option value="minutes">Minutes</option>
                                    <option value="hours">Hours</option>
                                    <option value="days">Days</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.scaleFactor')}</label>
                                <input type="number" step="any" value={registerModal.data.scale_factor ?? '1'} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, scale_factor: e.target.value as any } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.minVal')}</label>
                                <input type="number" step="any" value={registerModal.data.min_value ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, min_value: e.target.value as any } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.maxVal')}</label>
                                <input type="number" step="any" value={registerModal.data.max_value ?? ''} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, max_value: e.target.value as any } })} />
                            </div>
                            <div className="form-group">
                                <label>{t('detail.dataType')}</label>
                                <select value={registerModal.data.data_type || 'FLOAT'} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, data_type: e.target.value as any } })}>
                                    <option value="FLOAT">FLOAT</option>
                                    <option value="UNSIGNED_INT">UNSIGNED_INT</option>
                                    <option value="INT">INT</option>
                                    <option value="BOOL">BOOL</option>
                                </select>
                            </div>
                            <div className="form-group checkbox-group" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '1.8rem', marginRight: '8rem' }}>
                                <input type="checkbox" id="signed-checkbox" checked={registerModal.data.is_signed ?? false} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, is_signed: e.target.checked } })} />
                                <label htmlFor="signed-checkbox" style={{ margin: 0, marginLeft: '1rem' }}>{t('detail.isSigned')}</label>
                            </div>
                            <div className="form-group">
                                <label>{t('detail.role')}</label>
                                <select value={registerModal.data.role || 'value'} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, role: e.target.value as any } })}>
                                    <option value="value">value</option>
                                    <option value="status">status</option>
                                    <option value="command">command</option>
                                    <option value="set_point">set_point</option>
                                    <option value="open_degree">open_degree</option>
                                </select>
                            </div>
                            <div className="form-group checkbox-group" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '1.8rem', marginRight: '8rem', marginLeft: '-0.5rem' }}>
                                <input type="checkbox" id="writable-checkbox" checked={registerModal.data.writable ?? false} onChange={e => setRegisterModal({ ...registerModal, data: { ...registerModal.data, writable: e.target.checked } })} />
                                <label htmlFor="writable-checkbox" style={{ margin: 0, marginLeft: '1rem' }}>{t('detail.writable')}</label>
                            </div>
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setRegisterModal({ ...registerModal, isOpen: false })}>{t('btn.cancel')}</button>
                            <button className="primary" onClick={saveRegister}>{t('btn.save')}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
