import { HubScreen } from '@/components/HubScreen';
import { FileText, Download, Megaphone } from 'lucide-react-native';

export default function SAReports() {
  return (
    <HubScreen
      title="Reports"
      subtitle="Reports, exports & notifications"
      accentColor="#7C3AED"
      sections={[
        { title: 'Reports & Export', items: [
          { icon: FileText, label: 'Reports',       description: 'Platform activity and usage reports', color: '#7C3AED', path: '/reports' },
          { icon: Download, label: 'Export Center', description: 'Export any data as CSV / Excel', color: '#D97706', path: '/export-panel' },
        ] },
        { title: 'Notifications', items: [
          { icon: Megaphone, label: 'Notifications Center', description: 'Broadcast & send platform messages', color: '#D97706', path: '/notifications-center' },
        ] },
      ]}
    />
  );
}
