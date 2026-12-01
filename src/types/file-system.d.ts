interface VaultWritable {
  write(data: string | BufferSource | Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

interface VaultFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(options?: { keepExistingData?: boolean }): Promise<VaultWritable>;
  queryPermission?(options?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(options?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

interface Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<VaultFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    mode?: "read" | "readwrite";
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<VaultFileHandle[]>;
}
