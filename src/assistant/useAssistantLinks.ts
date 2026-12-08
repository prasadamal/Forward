import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useLinkingURL } from 'expo-linking';
import { navigationRef } from '../navigation/navigationRef';
import { useVault } from '../store/vault';
import { buildTree } from '../folders/tree';
import { newId } from '../utils/ids';
import { AssistantLink, findFolderByName, parseAssistantLink } from './links';

/**
 * Acts on forward://search, forward://save and forward://folder links (from
 * Siri, Shortcuts, Android App Shortcuts or Google's assistant). A link that
 * arrives while the vault is locked waits until it is unlocked, so the lock
 * screen always comes first. Saving asks before anything is added, because
 * any app or web page can open a link.
 */
export function useAssistantLinks(ready: boolean): void {
  const url = useLinkingURL();
  const handled = useRef<string | null>(null);
  const [pending, setPending] = useState<AssistantLink | null>(null);

  useEffect(() => {
    if (!url || url === handled.current) return;
    const link = parseAssistantLink(url);
    if (!link) return;
    handled.current = url;
    setPending(link);
  }, [url]);

  useEffect(() => {
    if (!ready || !pending || !navigationRef.isReady()) return;
    const link = pending;
    setPending(null);
    if (link.kind === 'search') {
      navigationRef.navigate('Search', { query: link.query });
    } else if (link.kind === 'folder') {
      const folder = findFolderByName(buildTree(useVault.getState().folders), link.name);
      if (folder) navigationRef.navigate('Folder', { folderId: folder.id });
      else navigationRef.navigate('Search', { query: link.name });
    } else {
      const preview = link.text.length > 160 ? `${link.text.slice(0, 160)}…` : link.text;
      Alert.alert('Save to Forward?', preview, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: () =>
            useVault.getState().enqueueShare({ id: newId(), receivedAt: Date.now(), text: link.text, files: [], origin: 'share' }),
        },
      ]);
    }
  }, [ready, pending]);
}
