import type { FileDropAreaProps } from './FileDropArea';
import { readBulkFile } from './files.web';

export function FileDropArea({ children, disabled, onFile }: FileDropAreaProps) {
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      }}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (!disabled && file) onFile(() => readBulkFile(file));
      }}
    >
      {children}
    </div>
  );
}
