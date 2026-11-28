import { useState } from 'react';
import { History, LogOut, MonitorSmartphone } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatDate } from '../lib/format';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, PageHeader, Spinner, Table, useToast,
} from '../components/ui';

interface Device {
  id: string;
  device_name: string | null;
  platform: string | null;
  device_model: string | null;
  os_version: string | null;
  app_version: string | null;
  status: string | null;
  trust_level: string | null;
  last_active_at: string | null;
  registered_at: string | null;
}

interface LoginEntry {
  id: string;
  device_name: string | null;
  platform: string | null;
  ip_address: string | null;
  success: number | boolean;
  failure_reason: string | null;
  created_at: string;
}

/** The signed-in staff member's own devices and sign-in history (read-only except sign-out of a device). */
export default function MyDevices() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  const [confirm, setConfirm] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  useDocumentTitle(t('mydevices.title'));

  const devices = useAsync(async (signal) => {
    const data = await api.get<{ devices: Device[] }>('/auth/devices', undefined, signal);
    return data.devices ?? [];
  }, []);

  const history = useAsync(async () => {
    const data = await api.post<{ history: LoginEntry[] }>('/device-binding', { action: 'get_login_history' });
    return data.history ?? [];
  }, []);

  const revoke = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.post('/auth/devices/revoke', { device_id: confirm.id, reason: 'user_request' });
      notify(t('common.success'));
      setConfirm(null);
      devices.reload();
    } catch (e) {
      notify(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={t('mydevices.title')} subtitle={t('mydevices.subtitle')} />

      <Card padded={false}>
        <div className="card-head padded-head"><h2><MonitorSmartphone size={16} /> {t('mydevices.devices')}</h2></div>
        {devices.loading ? <Spinner /> : devices.error ? <ErrorState message={devices.error} onRetry={devices.reload} /> : (devices.data ?? []).length === 0 ? <EmptyState /> : (
          <Table>
            <thead>
              <tr>
                <th>{t('mydevices.device')}</th>
                <th>{t('devices.platform')}</th>
                <th>{t('devices.trust')}</th>
                <th>{t('common.status')}</th>
                <th>{t('devices.lastActive')}</th>
                <th className="align-end">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {(devices.data ?? []).map((device) => (
                <tr key={device.id}>
                  <td>
                    <strong>{device.device_name ?? '-'}</strong>
                    <div className="muted small">{[device.device_model, device.app_version && `v${device.app_version}`].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td>{[device.platform, device.os_version].filter(Boolean).join(' ')}</td>
                  <td><Badge value={device.trust_level ?? 'normal'} /></td>
                  <td><Badge value={device.status ?? 'active'} /></td>
                  <td>{formatDate(device.last_active_at, lang, true)}</td>
                  <td className="align-end">
                    {device.status !== 'blocked' && (
                      <Button variant="danger" icon={<LogOut size={14} />} onClick={() => setConfirm(device)}>
                        {t('mydevices.signOut')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div style={{ height: 20 }} />

      <Card padded={false}>
        <div className="card-head padded-head"><h2><History size={16} /> {t('mydevices.history')}</h2></div>
        {history.loading ? <Spinner /> : history.error ? <ErrorState message={history.error} onRetry={history.reload} /> : (history.data ?? []).length === 0 ? <EmptyState /> : (
          <Table>
            <thead>
              <tr>
                <th>{t('mydevices.when')}</th>
                <th>{t('mydevices.device')}</th>
                <th>{t('devices.platform')}</th>
                <th>IP</th>
                <th>{t('common.status')}</th>
              </tr>
            </thead>
            <tbody>
              {(history.data ?? []).map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDate(entry.created_at, lang, true)}</td>
                  <td>{entry.device_name ?? '-'}</td>
                  <td>{entry.platform ?? '-'}</td>
                  <td className="muted small">{entry.ip_address ?? '-'}</td>
                  <td>
                    {Number(entry.success) ? <Badge value="success" /> : <Badge value="failing">{entry.failure_reason ?? t('mydevices.failed')}</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <ConfirmDialog
        open={!!confirm}
        title={t('mydevices.signOut')}
        message={t('mydevices.confirm')}
        confirmLabel={t('mydevices.signOut')}
        busy={busy}
        onConfirm={revoke}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
