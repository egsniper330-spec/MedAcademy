import { HubScreen } from '@/components/HubScreen';
import {
  Users, UserCog, Smartphone, HeartHandshake, Upload, Trash2, BookOpen, GraduationCap, UserPlus, BarChart2,
  Layers, HardDrive, ShieldAlert, ShieldCheck, ShieldX, AlertOctagon, AlertTriangle, Shield, Database, HeartPulse, Activity, Wrench,
} from 'lucide-react-native';

export default function SAPeople() {
  return (
    <HubScreen
      title="People"
      subtitle="Users, admins, devices & access"
      accentColor="#2DA8FF"
      sections={[

        { title: 'Accounts', items: [
          { icon: Users,     label: 'All Users',        description: 'Students, doctors & admins', color: '#2DA8FF', path: '/sa-users' },
          { icon: UserCog,   label: 'Admin Management', description: 'Admin accounts & permissions', color: '#EF4444', path: '/sa-admin-management' },
          { icon: Upload,    label: 'Bulk Import',      description: 'Import users and course data', color: '#16A34A', path: '/bulk-import' },
        ] },
        { title: 'Access & Devices', items: [
          { icon: Smartphone,     label: 'Devices',       description: 'User device limits & revocation', color: '#16A34A', path: '/sa-devices' },
          { icon: HeartHandshake, label: 'Impersonation', description: 'Log in as any user for debugging', color: '#2DA8FF', path: '/impersonation' },
          { icon: Trash2,         label: 'Trash',         description: 'Restore or permanently delete items', color: '#DC2626', path: '/trash-bin' },
        ] },
      ]}
    />
  );
}
