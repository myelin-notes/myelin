import { isPro } from '@myelin/editor/plan';
import { useUserPref } from '@/lib/use-user-pref';

export function useIsPro(): boolean {
  return isPro(useUserPref('plan'));
}
