import { Redirect } from 'expo-router';

import { useAuth } from '@/features/auth';
import { BerandaScreen } from '@/features/schedule/BerandaScreen';

export default function HomeScreen() {
  const { user } = useAuth();
  if (user?.role === 'aslab') return <Redirect href={'/aslab/master-lab' as any} />;
  return <BerandaScreen />;
}
