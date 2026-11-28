import { HubScreen } from '@/components/HubScreen';
import {
  Users, UserCog, Smartphone, HeartHandshake, Upload, Trash2, BookOpen, GraduationCap, UserPlus, BarChart2,
  Layers, HardDrive, ShieldAlert, ShieldCheck, ShieldX, AlertOctagon, AlertTriangle, Shield, Database, HeartPulse, Activity, Wrench, FileLock2, Lock,
} from 'lucide-react-native';

export default function SASecurity() {
  return (
    <HubScreen
      title="Security & Monitoring"
      subtitle="Threats, audit trail & system health"
      accentColor="#EF4444"
      sections={[

        { title: 'Security', items: [
          { icon: ShieldAlert,   label: 'Security Dashboard',   description: 'Login attempts, threats & alerts', color: '#EF4444', path: '/sec-dashboard' },
          { icon: ShieldCheck,   label: 'Security Policies',    description: 'Threat response policies & VPN whitelist', color: '#DC2626', path: '/sec-policies' },
          { icon: ShieldX,       label: 'Security Diagnostics', description: 'Detailed security event logs', color: '#9B1C1C', path: '/sec-diag' },
          { icon: AlertOctagon,  label: 'Violations',           description: 'Policy violations and offences', color: '#D97706', path: '/violation-management' },
          { icon: AlertTriangle, label: 'Fraud Alerts',         description: 'Suspicious activity detection', color: '#DC2626', path: '/fraud-alerts' },
        ] },
        { title: 'Audit', items: [
          { icon: Shield,   label: 'Audit Trail',  description: 'Full admin action audit log', color: '#DC2626', path: '/sa-audit' },
          { icon: Database, label: 'DB Audit',     description: 'Low-level database audit trail', color: '#D97706', path: '/db-audit' },
        ] },
        { title: 'System', items: [
          { icon: HeartPulse, label: 'System Health',      description: 'Server and service status', color: '#DC2626', path: '/health' },
          { icon: Lock,       label: 'Two-step verification', description: 'Authenticator app for your account', color: '#2563EB', path: '/mfa-setup' },
          { icon: FileLock2,  label: 'Watermark Service',  description: 'VPS, watermark engine & worker status', color: '#0EA5E9', path: '/watermark-service' },
          { icon: Activity,   label: 'System Diagnostics', description: 'Database, DRM, email & storage health', color: '#059669', path: '/system-providers' },
          { icon: Wrench,     label: 'Maintenance',        description: 'Enable / disable platform maintenance', color: '#DC2626', path: '/maintenance' },
        ] },
      ]}
    />
  );
}
