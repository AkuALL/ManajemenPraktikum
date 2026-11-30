import { Redirect } from 'expo-router';

import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import { BerandaScreen } from '@/features/schedule/BerandaScreen';

export default function HomeScreen() {
  const { user } = useAuth();

  if (user?.role === 'admin') {
    return <Redirect href={APP_ROUTES.DASHBOARD as never} />;
  }

  return <BerandaScreen />;
}
