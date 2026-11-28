import { HubScreen } from '@/components/HubScreen';
import {
  Users, UserCog, Smartphone, HeartHandshake, Upload, Trash2, BookOpen, GraduationCap, UserPlus, BarChart2,
  Layers, HardDrive, ShieldAlert, ShieldCheck, ShieldX, AlertOctagon, AlertTriangle, Shield, Database, HeartPulse, Activity, Wrench,
} from 'lucide-react-native';

export default function SALearning() {
  return (
    <HubScreen
      title="Learning"
      subtitle="Courses, structure, enrollments & media"
      accentColor="#7C3AED"
      sections={[

        { title: 'Courses & Structure', items: [
          { icon: BookOpen,      label: 'Courses',            description: 'All courses, status & search', color: '#7C3AED', path: '/sa-courses' },
          { icon: GraduationCap, label: 'Academic Structure', description: 'Universities, faculties, levels', color: '#2DA8FF', path: '/sa-academic' },
        ] },
        { title: 'Enrollments', items: [
          { icon: UserPlus,  label: 'Enrollment Manager', description: 'Manual course enrollments', color: '#0EA5E9', path: '/enrollment-manager' },
          { icon: BarChart2, label: 'Enrollment Stats',   description: 'Enrollment numbers & trends', color: '#16A34A', path: '/enrollment-stats' },
        ] },
        { title: 'Content & Media', items: [
          { icon: Layers,    label: 'Video Providers', description: 'YouTube provider availability', color: '#2DA8FF', path: '/video-providers' },
          { icon: HardDrive, label: 'Storage',         description: 'Bucket usage, cleanup & monitoring', color: '#2DA8FF', path: '/storage' },
        ] },
      ]}
    />
  );
}
