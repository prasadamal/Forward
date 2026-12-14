import { saveOrShareFile } from '../web/files';

/** Web: the browser's share sheet where it can share files (iPhone, Android), otherwise a download. */
export function shareFile(uri: string, opts: { mimeType?: string; UTI?: string; title?: string; fileName?: string }): Promise<void> {
  return saveOrShareFile(uri, opts);
}
