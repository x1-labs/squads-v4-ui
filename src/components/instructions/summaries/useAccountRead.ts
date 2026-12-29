import { Read, ReadResult } from '@/lib/accountState';
import { useProgramAccount } from './useProgramAccount';

/**
 * `useProgramAccount` for reads that tell a missing account (`value: null`)
 * apart from a failed one (`value: undefined`). `loading` stays true until the
 * read settled. `load` must not reject.
 */
export function useAccountRead<T>(
  key: string | undefined | false,
  load: () => Promise<ReadResult<T>>
): { value: Read<T>; loading: boolean } {
  const { data, loading } = useProgramAccount(key, load);
  return {
    value: data?.ok ? data.value : undefined,
    loading: Boolean(key) && (loading || data === null),
  };
}
