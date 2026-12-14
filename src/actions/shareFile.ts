import * as Sharing from 'expo-sharing';

/** Hands a file to the system share sheet (save to Files, send to an app…). */
export function shareFile(uri: string, opts: { mimeType?: string; UTI?: string; title?: string; fileName?: string }): Promise<void> {
  return Sharing.shareAsync(uri, { mimeType: opts.mimeType, UTI: opts.UTI, dialogTitle: opts.title });
}
