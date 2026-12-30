export type SourceDoc = {
  id: string;
  name: string;
  bytes: Uint8Array; // decrypted, in memory only
  pageCount: number;
};

export type PageRef = {
  id: string;
  sourceId: string;
  pageIndex: number; // zero-based
  rotation: 0 | 90 | 180 | 270; // added to the original rotation
};

export type Workspace = { sources: Record<string, SourceDoc>; pages: PageRef[] };
