import { HubScreen } from '@/components/HubScreen';
import { Paintbrush, FileText, Flag, Eye, Lock, CloudUpload, Globe, User, ShieldCheck } from 'lucide-react-native';

export default function SAPlatform() {
  return (
    <HubScreen
      title="Platform Settings"
      subtitle="Branding, pages, protection & app"
      accentColor="#6B7280"
      sections={[
        { title: 'Appearance & Content', items: [
          { icon: Paintbrush, label: 'Branding',  description: 'Logo, colours, platform identity', color: '#7C3AED', path: '/branding' },
          { icon: FileText,   label: 'CMS Pages', description: 'Static content and landing pages', color: '#16A34A', path: '/cms' },
        ] },
        { title: 'Features & Protection', items: [
          { icon: Flag,  label: 'Feature Flags',      description: 'Enable / disable platform capabilities', color: '#D97706', path: '/feature-flags' },
          { icon: Eye,   label: 'Content Protection', description: 'Watermark, screenshot & recording prevention', color: '#DC2626', path: '/content-protection', badge: 'DRM' },
          { icon: Lock,  label: 'Delete Permissions', description: 'Control what data can be deleted', color: '#9B1C1C', path: '/delete-permissions' },
        ] },
        { title: 'App & Support', items: [
          { icon: CloudUpload, label: 'App Updates',     description: 'Publish and manage app versions', color: '#0EA5E9', path: '/app-updates' },
          { icon: Globe,       label: 'Support Contact', description: 'Contact methods shown on the blocked screen', color: '#7C3AED', path: '/sa-support-settings' },
        ] },
        { title: 'My Account', items: [
          { icon: User,        label: 'Edit Profile', description: 'Your name, photo and details', color: '#7C3AED', path: '/edit-profile' },
          { icon: ShieldCheck, label: 'My Security',  description: 'Password and sign-in security', color: '#DC2626', path: '/security' },
        ] },
      ]}
    />
  );
}
