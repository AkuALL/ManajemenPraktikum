import { Redirect } from 'expo-router';

export default function LegacyMasterLabRoute() {
  return <Redirect href={'/aslab/master-lab' as any} />;
}
