import { Redirect } from 'expo-router';

import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import { BerandaScreen } from '@/features/schedule/BerandaScreen';

export default function ScheduleScreen() {
  const { user } = useAuth();

  if (user?.role === 'aslab') {
    return <Redirect href={APP_ROUTES.DASHBOARD as never} />;
  }

  return <BerandaScreen />;
}
