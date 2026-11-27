export type Rotation = 0 | 90 | 180 | 270;
export interface Rect { x: number; y: number; width: number; height: number }
export type InsertPosition = 'before' | 'after' | 'end';
export interface TextPatch { id: string; rect: Rect; text: string; original: string; image: string; native?: boolean; rightLimit?: number; previewRect?: Rect }
export interface PageState {
  id: string;
  sourceId: string;
  sourceIndex: number;
  rotation: Rotation;
  crop: Rect | null;
  deleted: boolean;
  box: Rect;
  originalRotation: Rotation;
  textPatches?: TextPatch[];
  blank?: { width: number; height: number };
}
export interface SourceFile { id: string; name: string; bytes: Uint8Array }
