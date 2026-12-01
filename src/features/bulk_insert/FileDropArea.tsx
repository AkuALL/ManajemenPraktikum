import type { ReactNode } from 'react';

export type BulkFile = { name: string; text: string };

export type FileDropAreaProps = {
  children: ReactNode;
  disabled: boolean;
  onFile: (read: () => Promise<BulkFile>) => void;
};

export function FileDropArea({ children }: FileDropAreaProps) {
  return children;
}
